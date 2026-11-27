package jp.co.tradeplatform.importdata;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/imports/invoices")
public class InvoiceImportController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final NotificationService notifications;
  private final ImportPreviewTokens tokens;

  public InvoiceImportController(
      NamedParameterJdbcTemplate db,
      ObjectMapper json,
      NotificationService notifications,
      ImportPreviewTokens tokens) {
    this.db = db;
    this.json = json;
    this.notifications = notifications;
    this.tokens = tokens;
  }

  private record Upload(
      String name,
      byte[] bytes,
      String fileHash,
      String contentHash,
      InvoiceWorkbookParser.Parsed parsed) {}

  private Upload read(MultipartFile file) throws IOException {
    String name =
        Optional.ofNullable(file.getOriginalFilename()).orElse("").replaceAll("[\\\\/\\r\\n]", "_");
    if (!name.toLowerCase(Locale.ROOT).endsWith(".xlsx")
        || name.length() > 255
        || file.getSize() > WorkbookSourceSupport.MAX_BYTES)
      throw WorkbookSourceSupport.bad("10MB以下の .xlsx を選択してください（ファイル名255文字まで）");
    byte[] bytes = file.getBytes();
    var parsed = new InvoiceWorkbookParser().parse(bytes);
    return new Upload(
        name,
        bytes,
        ImportContentHashes.hash(bytes),
        ImportContentHashes.rows(json, parsed.rows(), parsed.headers()),
        parsed);
  }

  private List<Map<String, Object>> duplicates(Upload u) {
    return db.queryForList(
        "SELECT batch_id,file_name,created_at FROM t_invoice_import_batch WHERE file_sha256=:f OR"
            + " content_sha256=:c",
        Map.of("f", u.fileHash(), "c", u.contentHash()));
  }

  private List<Map<String, Object>> view(List<InvoiceWorkbookParser.SourceRow> rows)
      throws IOException {
    List<Map<String, Object>> result = new ArrayList<>();
    for (var row : rows) result.add(PackingSourceView.read(json, json.writeValueAsString(row)));
    return result;
  }

  @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @PreAuthorize("@importPermission.allowed(authentication)")
  public Map<String, Object> preview(
      @RequestPart("file") MultipartFile file, Principal user, HttpServletRequest request)
      throws IOException {
    request.setAttribute("notification.fileName", file.getOriginalFilename());
    Upload u = read(file);
    var p = u.parsed();
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("fileName", u.name());
    result.put("fileHash", u.fileHash());
    result.put("sheetName", p.sheetName());
    result.put("headerRow", p.headerRow());
    result.put("headers", p.headers());
    result.put("rowCount", p.rows().size());
    result.put("contractCount", p.contractCount());
    result.put("reviewRows", p.reviewRows());
    result.put("errorCount", p.errorRows());
    result.put("formulaCount", p.formulaCount());
    result.put("missingCacheCount", p.missingCacheCount());
    result.put("rows", view(p.rows()));
    result.put("duplicates", duplicates(u));
    result.put("canImport", p.errorRows() == 0);
    result.put(
        "validationToken",
        tokens.issue("invoice", user.getName(), u.fileHash() + ":" + u.contentHash()));
    var contracts =
        p.rows().stream()
            .map(InvoiceWorkbookParser.SourceRow::contractNo)
            .filter(s -> !s.isBlank())
            .distinct()
            .toList();
    result.put(
        "overlapContracts",
        contracts.isEmpty()
            ? List.of()
            : db.queryForList(
                "SELECT DISTINCT contract_no FROM t_invoice_source_row WHERE contract_no IN"
                    + " (:contracts) ORDER BY contract_no",
                Map.of("contracts", contracts),
                String.class));
    notifications.record(
        user.getName(),
        "invoice-upload:" + u.fileHash(),
        NotificationService.Type.FILE_UPLOAD,
        NotificationService.fileName(u.name()) + " のインボイス集計をプレビューしました（未保存）。");
    return result;
  }

  @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @PreAuthorize("@importPermission.allowed(authentication)")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> save(
      @RequestPart("file") MultipartFile file,
      @RequestParam String previewHash,
      @RequestParam(defaultValue = "") String validationToken,
      @RequestParam(defaultValue = "false") boolean acknowledgeReview,
      Principal user,
      HttpServletRequest request)
      throws IOException {
    request.setAttribute("notification.fileName", file.getOriginalFilename());
    Upload u = read(file);
    var p = u.parsed();
    if (!u.fileHash().equals(previewHash))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "ファイルがプレビュー時と異なります。再度プレビューしてください");
    if (!acknowledgeReview) throw WorkbookSourceSupport.bad("原資料・要確認事項を確認してから保存してください");
    tokens.verify(validationToken, "invoice", user.getName(), u.fileHash() + ":" + u.contentHash());
    if (p.errorRows() > 0)
      throw WorkbookSourceSupport.bad("契約番号等にエラーがあります。Excelを修正して再度プレビューしてください");
    if (!duplicates(u).isEmpty())
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "同じファイルまたは同じ内容は既に保存されています。取込み履歴を確認してください");
    try {
      long batch =
          db.queryForObject(
              """
              INSERT INTO t_invoice_import_batch(file_name,file_sha256,content_sha256,sheet_name,parser_version,header_data,file_content,row_count,contract_count,review_rows,created_by)
              VALUES(:name,:file,:content,:sheet,'invoice-summary-v1',CAST(:headers AS jsonb),:bytes,:rows,:contracts,:reviews,:user) RETURNING batch_id
              """,
              new MapSqlParameterSource("name", u.name())
                  .addValue("file", u.fileHash())
                  .addValue("content", u.contentHash())
                  .addValue("sheet", p.sheetName())
                  .addValue("headers", json.writeValueAsString(p.headers()))
                  .addValue("bytes", u.bytes())
                  .addValue("rows", p.rows().size())
                  .addValue("contracts", p.contractCount())
                  .addValue("reviews", p.reviewRows())
                  .addValue("user", user.getName()),
              Long.class);
      List<MapSqlParameterSource> rows = new ArrayList<>();
      for (var r : p.rows())
        rows.add(
            new MapSqlParameterSource("batch", batch)
                .addValue("row", r.sourceRow())
                .addValue("contract", r.contractNo())
                .addValue("sequence", r.sequenceNo())
                .addValue("goods", r.goods())
                .addValue("model", r.modelNo())
                .addValue("maker", r.maker())
                .addValue("manufacturing", r.manufacturingDate())
                .addValue("qty", r.quantity())
                .addValue("unit", r.quantityUnit())
                .addValue("price", r.unitPrice())
                .addValue("amount", r.total())
                .addValue("contractTotal", r.contractTotal())
                .addValue("party", r.contractParty())
                .addValue("currency", r.currencyCode())
                .addValue("review", !r.warnings().isEmpty())
                .addValue("data", json.writeValueAsString(r)));
      db.batchUpdate(
          """
          INSERT INTO t_invoice_source_row(batch_id,source_row,contract_no,sequence_no,goods,model_no,maker,manufacturing_date,quantity,quantity_unit,unit_price,line_amount,contract_total,contract_party,currency_code,needs_review,data)
          VALUES(:batch,:row,:contract,:sequence,:goods,:model,:maker,:manufacturing,:qty,:unit,:price,:amount,:contractTotal,:party,:currency,:review,CAST(:data AS jsonb))
          """,
          rows.toArray(new MapSqlParameterSource[0]));
      notifications.record(
          user.getName(),
          "invoice-import:" + batch,
          NotificationService.Type.DATA_IMPORT,
          NotificationService.fileName(u.name()) + "：インボイス原資料 " + rows.size() + " 行を保存しました。");
      return Map.of(
          "batchId",
          batch,
          "rowCount",
          rows.size(),
          "contractCount",
          p.contractCount(),
          "reviewRows",
          p.reviewRows());
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "重複またはデータ競合のため、今回の保存を全て取り消しました");
    }
  }

  @GetMapping("/batches")
  public List<Map<String, Object>> batches() {
    return db.queryForList(
        "SELECT"
            + " batch_id,file_name,sheet_name,row_count,contract_count,review_rows,created_by,created_at"
            + " FROM t_invoice_import_batch ORDER BY batch_id DESC LIMIT 50",
        Map.of());
  }

  @GetMapping("/batches/{id}/rows")
  public Map<String, Object> rows(
      @PathVariable long id,
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "false") boolean reviewOnly,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    if (page < 0 || size < 1 || size > 100 || keyword.length() > 200)
      throw WorkbookSourceSupport.bad("検索条件・ページを確認してください");
    if (db.queryForObject(
            "SELECT count(*) FROM t_invoice_import_batch WHERE batch_id=:id",
            Map.of("id", id),
            Integer.class)
        == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "取込み履歴がありません");
    Map<String, Object> params =
        new HashMap<>(
            Map.of(
                "id",
                id,
                "limit",
                size,
                "offset",
                (long) page * size,
                "q",
                SearchText.contains(keyword.strip())));
    String where =
        " WHERE batch_id=:id"
            + (reviewOnly ? " AND needs_review" : "")
            + (keyword.isBlank()
                ? ""
                : " AND (contract_no ILIKE :q OR goods ILIKE :q OR model_no ILIKE :q OR maker ILIKE"
                    + " :q)");
    long total =
        db.queryForObject("SELECT count(*) FROM t_invoice_source_row" + where, params, Long.class);
    var rows =
        db.query(
            "SELECT source_id,data::text FROM t_invoice_source_row"
                + where
                + " ORDER BY source_row LIMIT :limit OFFSET :offset",
            params,
            (rs, n) -> {
              try {
                var row = PackingSourceView.read(json, rs.getString("data"));
                row.put("sourceId", rs.getString("source_id"));
                return row;
              } catch (JacksonException e) {
                throw new IllegalStateException(e);
              }
            });
    return Map.of("rows", rows, "total", total, "page", page, "size", size);
  }

  @GetMapping("/batches/{id}/file")
  public ResponseEntity<byte[]> original(@PathVariable long id) {
    var rows =
        db.queryForList(
            "SELECT file_name,file_content FROM t_invoice_import_batch WHERE batch_id=:id",
            Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "元ファイルがありません");
    var row = rows.getFirst();
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "private, no-store")
        .header(
            "Content-Disposition",
            ContentDisposition.attachment()
                .filename((String) row.get("file_name"), StandardCharsets.UTF_8)
                .build()
                .toString())
        .body((byte[]) row.get("file_content"));
  }
}
