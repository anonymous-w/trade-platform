package jp.co.tradeplatform.export;

import tools.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.config.RecordPermission;
import jp.co.tradeplatform.deadline.DeadlineStatus;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Paginated real records; source archives and manual entries stay explicitly unverified. */
@RestController
@RequestMapping("/api/business-exports")
public class BusinessExportController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final RecordPermission recordPermission;

  public BusinessExportController(
      NamedParameterJdbcTemplate db, ObjectMapper json, RecordPermission recordPermission) {
    this.db = db;
    this.json = json;
    this.recordPermission = recordPermission;
  }

  private static final String PACKING =
      """
      SELECT 'registration'::text AS kind, r.registration_id AS record_id,
        r.contract_no, NULL::text AS line_no, r.equipment_name, r.model_no, r.manufacturer, r.part_name,
        r.quantity::text, NULL::text AS quantity_unit, r.width_mm::text, r.depth_mm::text, r.height_mm::text,
        r.weight_kg::text, r.volume_m3::text, r.container_text, r.departure_port, r.destination_port,
        NULL::text AS file_name, NULL::text AS sequence_no, NULL::text AS freight_amount
      FROM t_export_registration r WHERE r.deleted_at IS NULL
      UNION ALL
      SELECT 'source', r.source_id, r.contract_no, r.source_row::text,
        r.equipment_name, r.model_no, NULL::text, r.part_name,
        r.data->>'quantity', r.data->>'quantityUnit', r.data->>'widthMm', r.data->>'depthMm',
        r.data->>'heightMm', r.data->>'weightKg', r.data->>'volumeM3', r.data->>'containerText',
        r.data->>'departurePort', r.data->>'destinationPort', b.file_name,
        COALESCE(NULLIF(r.data->>'sequenceNo',''),NULLIF(r.data->'rawCells'->'C'->>'value','')), r.data->>'freightAmount'
      FROM v_packing_source_row r JOIN t_packing_import_batch b ON b.batch_id=r.batch_id WHERE r.deleted_at IS NULL AND r.superseded_at IS NULL
      """;
  // Invoice results come only from imported or manually registered invoice lines.
  private static final String INVOICE =
      """
      SELECT 'invoice-source'::text AS kind, r.source_id AS record_id, r.contract_no,
        r.source_row::text AS line_no, r.goods AS equipment_name, r.model_no, r.maker AS manufacturer,
        r.quantity::text AS quantity, r.quantity_unit, r.unit_price::text AS unit_price,
        r.line_amount::text AS line_amount, r.contract_total::text AS contract_total, r.currency_code,
        r.sequence_no, r.manufacturing_date, r.contract_party
      FROM v_invoice_source_row r WHERE r.deleted_at IS NULL AND r.superseded_at IS NULL
      """;

  private static String sourceRecords(String type) {
    return "SELECT records.*,COALESCE(pb.batch_id,ib.batch_id) AS"
        + " source_batch_id,COALESCE(pb.file_name,ib.file_name) AS"
        + " source_file_name,COALESCE(pb.sheet_name,ib.sheet_name) AS"
        + " source_sheet_name,COALESCE(ps.source_row,ins.source_row) AS"
        + " source_row,COALESCE(ps.version,ins.version,mr.version) AS"
        + " record_version,COALESCE(ps.deleted_at,ins.deleted_at,mr.deleted_at) AS"
        + " deleted_at,COALESCE(ps.superseded_at,ins.superseded_at) AS"
        + " superseded_at,COALESCE(ps.superseded_by_batch,ins.superseded_by_batch) AS"
        + " superseded_by_batch FROM ("
        + (type.equals("packing") ? PACKING : INVOICE)
        + ") records LEFT JOIN v_packing_source_row ps ON records.kind='source' AND"
        + " ps.source_id=records.record_id LEFT JOIN t_packing_import_batch pb ON"
        + " pb.batch_id=ps.batch_id LEFT JOIN v_invoice_source_row ins ON"
        + " records.kind='invoice-source' AND ins.source_id=records.record_id LEFT JOIN"
        + " t_invoice_import_batch ib ON ib.batch_id=ins.batch_id LEFT JOIN t_export_registration"
        + " mr ON records.kind='registration' AND mr.registration_id=records.record_id";
  }

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Map<String, Object> search(
      @RequestParam(defaultValue = "packing") String type,
      @RequestParam(defaultValue = "") String contract,
      @RequestParam(defaultValue = "") String equipment,
      @RequestParam(defaultValue = "") String model,
      @RequestParam(defaultValue = "") String manufacturer,
      @RequestParam(defaultValue = "all") String source,
      @RequestParam(required = false) Long batch,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      @RequestParam(defaultValue = "contract") String sort,
      @RequestParam(defaultValue = "asc") String order) {
    String sortSql = sortExpression(type, sort);
    if (sortSql == null || !Set.of("asc", "desc").contains(order))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "並び順の指定を確認してください");
    if (!Set.of("all", "packing", "invoice").contains(source)
        || (batch != null && (batch <= 0 || source.equals("all")))
        || !Set.of("packing", "invoice").contains(type)
        || page < 0
        || size < 1
        || size > 100
        || List.of(contract, equipment, model, manufacturer).stream()
            .anyMatch(s -> s.length() > 200))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "検索条件・ページを確認してください（検索文字200字以内、表示件数1〜100）");
    StringBuilder where = new StringBuilder(" WHERE 1=1");
    Map<String, Object> args = new HashMap<>(Map.of("limit", size, "offset", (long) page * size));
    filter(where, args, "contract_no", "contract", contract);
    filter(where, args, "equipment_name", "equipment", equipment);
    filter(where, args, "model_no", "model", model);
    if (!manufacturer.isBlank()) {
      where.append(" AND (kind='source' OR manufacturer ILIKE :manufacturer)");
      args.put("manufacturer", SearchText.contains(manufacturer.strip()));
    }
    if (!source.equals("all")) {
      where.append(" AND kind=:sourceKind");
      args.put("sourceKind", source.equals("packing") ? "source" : "invoice-source");
    }
    if (batch != null) {
      where.append(" AND source_batch_id=:sourceBatch");
      args.put("sourceBatch", batch);
    }
    String from = " FROM (" + sourceRecords(type) + ") records";
    long total = db.queryForObject("SELECT count(*)" + from + where, args, Long.class);
    // The chosen column first; the original contract/kind/record order keeps ties (and the default)
    // stable.
    var rows =
        db.queryForList(
            "SELECT *"
                + from
                + where
                + " ORDER BY "
                + sortSql
                + " "
                + order.toUpperCase(Locale.ROOT)
                + " NULLS LAST,contract_no ASC NULLS LAST,kind,record_id"
                + " LIMIT :limit OFFSET :offset",
            args);
    // Aggregate the same filtered dataset before pagination, never the repeated Excel contract
    // total.
    // PostgreSQL NUMERIC and text on the wire retain decimal precision; absent amounts stay absent.
    var summaries =
        type.equals("invoice")
            ? db.queryForList(
                "SELECT contract_no AS \"contractNo\",NULLIF(btrim(currency_code),'') AS"
                    + " \"currencyCode\",sum(NULLIF(line_amount,'')::numeric)::text AS"
                    + " amount,count(*) AS \"rowCount\",count(*) FILTER(WHERE"
                    + " NULLIF(line_amount,'') IS NULL) AS \"missingAmountCount\""
                    + from
                    + where
                    + " GROUP BY contract_no,NULLIF(btrim(currency_code),'') ORDER BY contract_no"
                    + " NULLS LAST,NULLIF(btrim(currency_code),'') NULLS LAST",
                args)
            : List.of();
    return Map.of(
        "rows",
        rows,
        "total",
        total,
        "page",
        page,
        "size",
        size,
        "type",
        type,
        "summaries",
        summaries);
  }

  /**
   * Whitelisted sort columns per list; numbers stored as text sort numerically, non-numbers last.
   */
  static String sortExpression(String type, String sort) {
    String number = "CASE WHEN %1$s ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN CAST(%1$s AS numeric) END";
    return switch (sort) {
      case "contract" -> "contract_no";
      case "equipment" -> "equipment_name";
      case "model" -> "model_no";
      case "quantity" -> String.format(number, "quantity");
      case "manufacturer" -> type.equals("invoice") ? "manufacturer" : null;
      case "amount" -> type.equals("invoice") ? String.format(number, "line_amount") : null;
      case "weight" -> type.equals("packing") ? String.format(number, "weight_kg") : null;
      case "volume" -> type.equals("packing") ? String.format(number, "volume_m3") : null;
      default -> null;
    };
  }

  private static void filter(
      StringBuilder where, Map<String, Object> args, String col, String name, String value) {
    if (!value.isBlank()) {
      where.append(" AND " + col + " ILIKE :" + name);
      args.put(name, SearchText.contains(value.strip()));
    }
  }

  /**
   * Complete, read-only business columns for exactly the selected record. Decimal and JSON values
   * become strings so the browser cannot round source values. No authentication tables, file
   * contents, or inferred customer/contract links are read.
   */
  @GetMapping("/details/{kind}/{id}")
  public Map<String, Object> detail(
      @PathVariable String kind, @PathVariable long id, Authentication auth) {
    if (!Set.of("registration", "source", "invoice-source").contains(kind)
        || id == 0
        || id == Long.MIN_VALUE)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    String view = kind.equals("invoice-source") ? "invoice" : "packing";
    Map<String, Object> p = new HashMap<>(Map.of("kind", kind, "id", id));
    var found =
        db.queryForList(
            "SELECT * FROM ("
                + sourceRecords(view)
                    .replace(" AND r.superseded_at IS NULL", "")
                    .replace("WHERE r.deleted_at IS NULL", "")
                + ") records WHERE kind=:kind AND record_id=:id",
            p);
    if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    var record = found.getFirst();
    if (record.get("deleted_at") != null
        && auth.getAuthorities().stream().noneMatch(a -> a.getAuthority().equals("ROLE_ADMIN")))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    List<Map<String, Object>> sections = new ArrayList<>();
    switch (kind) {
      case "source" -> {
        section(
            sections,
            "source",
            "包装原資料（全列・元セル）",
            "SELECT * FROM v_packing_source_row WHERE source_id=:id",
            p);
        section(
            sections,
            "batch",
            "取込み情報（全列）",
            "SELECT"
                + " b.batch_id,b.file_name,b.file_sha256,b.content_sha256,b.sheet_name,b.parser_version,b.row_count,b.contract_count,b.review_rows,b.created_by,b.created_at,b.header_data"
                + " FROM t_packing_import_batch b JOIN t_packing_source_row r ON"
                + " r.batch_id=b.batch_id WHERE r.source_id=:id",
            p);
      }
      case "invoice-source" -> {
        section(
            sections,
            "source",
            "インボイス原資料（全列・元セル）",
            "SELECT * FROM v_invoice_source_row WHERE source_id=:id",
            p);
        section(
            sections,
            "batch",
            "取込み情報（全列）",
            "SELECT"
                + " b.batch_id,b.file_name,b.file_sha256,b.content_sha256,b.sheet_name,b.parser_version,b.row_count,b.contract_count,b.review_rows,b.created_by,b.created_at,b.header_data"
                + " FROM t_invoice_import_batch b JOIN t_invoice_source_row r ON"
                + " r.batch_id=b.batch_id WHERE r.source_id=:id",
            p);
      }
      case "registration" ->
          section(
              sections,
              "registration",
              "手入力データ（全列）",
              "SELECT * FROM t_export_registration WHERE registration_id=:id",
              p);
    }
    return Map.of(
        "kind",
        kind,
        "view",
        view,
        "record",
        stringValues(record),
        "sections",
        sections,
        "canEdit",
        recordPermission.canEdit(auth, kind, id));
  }

  private void section(
      List<Map<String, Object>> sections,
      String key,
      String title,
      String sql,
      Map<String, Object> p) {
    var rows = db.queryForList(sql, p);
    if (!rows.isEmpty())
      sections.add(
          Map.of(
              "key",
              key,
              "title",
              title,
              "rows",
              rows.stream().map(BusinessExportController::stringValues).toList()));
  }

  private static final DateTimeFormatter BUSINESS_TIME =
      DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm").withZone(DeadlineStatus.BUSINESS_ZONE);

  /** Exact text for every value; timestamps in Japan time (the server itself runs in UTC). */
  private static Map<String, String> stringValues(Map<String, Object> row) {
    Map<String, String> result = new LinkedHashMap<>();
    row.forEach(
        (key, value) ->
            result.put(
                key,
                value == null
                    ? null
                    : value instanceof Timestamp time
                        ? BUSINESS_TIME.format(time.toInstant())
                        : value instanceof OffsetDateTime time
                            ? BUSINESS_TIME.format(time)
                            : value.toString()));
    return result;
  }
}
