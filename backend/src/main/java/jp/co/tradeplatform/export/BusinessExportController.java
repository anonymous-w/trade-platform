package jp.co.tradeplatform.export;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.config.RecordPermission;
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
      SELECT 'registration'::text AS kind, r.registration_id AS record_id, NULL::bigint AS export_id,
        r.contract_no, NULL::text AS line_no, r.equipment_name, r.model_no, r.manufacturer, r.part_name,
        r.quantity::text, NULL::text AS quantity_unit, r.width_mm::text, r.depth_mm::text, r.height_mm::text,
        r.weight_kg::text, r.volume_m3::text, r.container_text, r.departure_port, r.destination_port,
        NULL::text AS file_name, NULL::text AS sequence_no, NULL::text AS freight_amount
      FROM t_export_registration r WHERE r.deleted_at IS NULL
      UNION ALL
      SELECT 'source', r.source_id, NULL::bigint, r.contract_no, r.source_row::text,
        r.equipment_name, r.model_no, NULL::text, r.part_name,
        r.data->>'quantity', r.data->>'quantityUnit', r.data->>'widthMm', r.data->>'depthMm',
        r.data->>'heightMm', r.data->>'weightKg', r.data->>'volumeM3', r.data->>'containerText',
        r.data->>'departurePort', r.data->>'destinationPort', b.file_name,
        COALESCE(NULLIF(r.data->>'sequenceNo',''),NULLIF(r.data->'rawCells'->'C'->>'value','')), r.data->>'freightAmount'
      FROM v_packing_source_row r JOIN t_packing_import_batch b ON b.batch_id=r.batch_id WHERE r.deleted_at IS NULL
      UNION ALL
      SELECT 'export', COALESCE(p.packing_id,-ei.export_item_id), e.export_id, e.contract_no,
        p.line_no::text, ei.equipment_name, ei.model_no, product.manufacturer, p.part_name,
        CASE WHEN p.packing_id IS NULL THEN ei.quantity::text ELSE p.pcs::text END,
        CASE WHEN p.packing_id IS NULL THEN NULL::text ELSE 'PCS' END,
        p.width_mm::text, p.length_mm::text, p.height_mm::text, p.gross_weight_kg::text, p.volume_m3::text,
        (SELECT string_agg(c.container_type || ' × ' || c.container_qty || ' (' || c.record_basis || ')', ', ' ORDER BY c.export_container_id)
         FROM t_export_container c WHERE c.export_id=e.export_id), e.ship_from, e.ship_to, NULL::text,
        p.line_no::text, NULL::text
      FROM t_export e JOIN t_export_item ei ON ei.export_id=e.export_id
        LEFT JOIN m_product product ON product.product_id=ei.product_id
        LEFT JOIN t_packing_list p ON p.export_id=e.export_id AND p.export_item_id=ei.export_item_id
      """;
  // Invoice results come only from actual invoice records; no packing/manual projections.
  private static final String INVOICE =
      """
      SELECT 'invoice'::text AS kind, COALESCE(d.invoice_detail_id,-i.invoice_id) AS record_id, e.export_id,
        COALESCE(NULLIF(i.contract_no,''),e.contract_no) AS contract_no, d.line_no::text AS line_no,
        d.item_name AS equipment_name, d.model_no, product.manufacturer, NULL::text AS manufacture_year,
        d.quantity::text, d.unit_code AS quantity_unit, d.unit_price::text, d.line_amount::text,
        NULL::text AS contract_total, i.total_amount::text AS invoice_total, i.currency_code, i.invoice_no,
        d.line_no::text AS sequence_no, NULL::text AS manufacturing_date, NULL::text AS contract_party
      FROM t_invoice i JOIN t_export e ON e.export_id=i.export_id
        LEFT JOIN t_invoice_detail d ON d.invoice_id=i.invoice_id AND d.export_id=i.export_id
        LEFT JOIN t_export_item ei ON ei.export_id=d.export_id AND ei.export_item_id=d.export_item_id
        LEFT JOIN m_product product ON product.product_id=ei.product_id
      UNION ALL
      SELECT 'invoice-source', r.source_id, NULL::bigint, r.contract_no, r.source_row::text,
        r.goods,r.model_no,r.maker,NULL::text,r.quantity::text,r.quantity_unit,r.unit_price::text,
        r.line_amount::text,r.contract_total::text,NULL::text,r.currency_code,NULL::text,
        r.sequence_no,r.manufacturing_date,r.contract_party
      FROM v_invoice_source_row r WHERE r.deleted_at IS NULL
      """;

  private static String sourceRecords(String type) {
    return "SELECT records.*,COALESCE(pb.batch_id,ib.batch_id) AS"
        + " source_batch_id,COALESCE(pb.file_name,ib.file_name) AS"
        + " source_file_name,COALESCE(pb.sheet_name,ib.sheet_name) AS"
        + " source_sheet_name,COALESCE(ps.source_row,ins.source_row) AS"
        + " source_row,COALESCE(ps.version,ins.version,mr.version) AS"
        + " record_version,COALESCE(ps.deleted_at,ins.deleted_at,mr.deleted_at) AS"
        + " deleted_at FROM ("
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
                + " NULLS LAST,contract_no ASC NULLS LAST,kind,record_id,export_id NULLS FIRST"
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
    if (!Set.of("registration", "source", "export", "invoice", "invoice-source").contains(kind)
        || id == 0
        || id == Long.MIN_VALUE)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    String view = kind.equals("invoice") || kind.equals("invoice-source") ? "invoice" : "packing";
    Map<String, Object> p = new HashMap<>(Map.of("kind", kind, "id", id));
    var found =
        db.queryForList(
            "SELECT * FROM ("
                + sourceRecords(view).replace("WHERE r.deleted_at IS NULL", "")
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
      case "export", "invoice" -> {
        p.put("exportId", record.get("export_id"));
        section(
            sections, "export", "輸出案件（全列）", "SELECT * FROM t_export WHERE export_id=:exportId", p);
        if (kind.equals("export")) {
          if (id > 0) {
            section(
                sections,
                "packing",
                "選択した包装明細（全列）",
                "SELECT * FROM t_packing_list WHERE packing_id=:id",
                p);
            section(
                sections,
                "packingHeader",
                "パッキングリスト情報（全列）",
                "SELECT h.* FROM t_packing_list_header h JOIN t_packing_list r ON"
                    + " r.export_id=h.export_id AND r.packing_list_id=h.packing_list_id WHERE"
                    + " r.packing_id=:id",
                p);
            p.put(
                "itemId",
                db.queryForObject(
                    "SELECT export_item_id FROM t_packing_list WHERE packing_id=:id",
                    p,
                    Long.class));
          } else p.put("itemId", -id);
        } else {
          long invoiceId;
          if (id > 0) {
            section(
                sections,
                "invoiceLine",
                "選択したインボイス明細（全列）",
                "SELECT * FROM t_invoice_detail WHERE invoice_detail_id=:id",
                p);
            var line =
                db.queryForList(
                        "SELECT invoice_id,export_item_id FROM t_invoice_detail WHERE"
                            + " invoice_detail_id=:id",
                        p)
                    .getFirst();
            invoiceId = ((Number) line.get("invoice_id")).longValue();
            p.put("itemId", line.get("export_item_id"));
          } else invoiceId = -id;
          p.put("invoiceId", invoiceId);
          section(
              sections,
              "invoice",
              "インボイス情報（全列）",
              "SELECT * FROM t_invoice WHERE invoice_id=:invoiceId AND export_id=:exportId",
              p);
        }
        if (p.get("itemId") != null) {
          section(
              sections,
              "equipment",
              "設備情報（全列）",
              "SELECT * FROM t_export_item WHERE export_item_id=:itemId AND export_id=:exportId",
              p);
          section(
              sections,
              "product",
              "関連商品マスタ（全列）",
              "SELECT product.* FROM m_product product JOIN t_export_item e ON"
                  + " e.product_id=product.product_id WHERE e.export_item_id=:itemId AND"
                  + " e.export_id=:exportId",
              p);
        }
        section(
            sections,
            "containers",
            "コンテナ記録（全列・記録根拠）",
            "SELECT * FROM t_export_container WHERE export_id=:exportId ORDER BY"
                + " export_container_id",
            p);
        section(
            sections,
            "order",
            "関連受注情報（全列）",
            "SELECT o.* FROM t_order o JOIN t_export e ON e.order_id=o.order_id AND"
                + " e.customer_id=o.customer_id WHERE e.export_id=:exportId",
            p);
      }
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

  private static Map<String, String> stringValues(Map<String, Object> row) {
    Map<String, String> result = new LinkedHashMap<>();
    row.forEach((key, value) -> result.put(key, value == null ? null : value.toString()));
    return result;
  }
}
