package jp.co.tradeplatform.importdata;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.*;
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
@RequestMapping("/api/imports/packing")
public class PackingImportController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final NotificationService notifications;
  private final PackingWorkbookParser parser = new PackingWorkbookParser();
  private final ImportPreviewTokens tokens;

  public PackingImportController(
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
      String fileHash,
      String contentHash,
      byte[] bytes,
      PackingWorkbookParser.Parsed parsed) {}

  private Upload read(MultipartFile file) throws IOException {
    String name =
        Optional.ofNullable(file.getOriginalFilename()).orElse("").replaceAll("[\\\\/\\r\\n]", "_");
    if (!name.toLowerCase(Locale.ROOT).endsWith(".xlsx")
        || name.length() > 255
        || file.getSize() > PackingWorkbookParser.MAX_BYTES)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "10MB以下の .xlsx ファイルを選択してください（ファイル名255文字まで）");
    byte[] bytes = file.getBytes();
    var parsed = parser.parse(bytes);
    return new Upload(
        name,
        hash(bytes),
        ImportContentHashes.rows(json, parsed.rows(), parsed.headers()),
        bytes,
        parsed);
  }

  private static String hash(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private List<Map<String, Object>> duplicates(Upload upload) {
    return db.queryForList(
        "SELECT batch_id,file_name,created_at FROM t_packing_import_batch WHERE file_sha256=:f OR"
            + " content_sha256=:c",
        Map.of("f", upload.fileHash(), "c", upload.contentHash()));
  }

  private List<Map<String, Object>> viewRows(List<PackingWorkbookParser.SourceRow> rows)
      throws JsonProcessingException {
    List<Map<String, Object>> result = new ArrayList<>();
    for (var row : rows) result.add(PackingSourceView.read(json, json.writeValueAsString(row)));
    return result;
  }

  @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @PreAuthorize("@importPermission.allowed(authentication)")
  public Map<String, Object> preview(
      @RequestPart("file") MultipartFile file, Principal principal, HttpServletRequest request)
      throws IOException {
    request.setAttribute("notification.fileName", file.getOriginalFilename());
    Upload upload = read(file);
    var parsed = upload.parsed();
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("fileName", upload.name());
    result.put("fileHash", upload.fileHash());
    result.put("sheetName", parsed.sheetName());
    result.put("rowCount", parsed.rows().size());
    result.put("contractCount", parsed.contractCount());
    result.put("reviewRows", parsed.reviewRows());
    result.put("errorCount", parsed.errorRows());
    result.put("headerRow", parsed.headerRow());
    result.put("headers", parsed.headers());
    result.put("rows", viewRows(parsed.rows()));
    result.put(
        "formulaCount",
        parsed.rows().stream()
            .flatMap(r -> r.rawCells().values().stream())
            .filter(c -> !c.formula().isBlank())
            .count());
    result.put(
        "missingCacheCount",
        parsed.rows().stream()
            .flatMap(r -> r.rawCells().values().stream())
            .filter(c -> !c.formula().isBlank() && c.value().isBlank())
            .count());
    result.put(
        "reviewSamples",
        viewRows(parsed.rows().stream().filter(r -> !r.warnings().isEmpty()).limit(100).toList()));
    result.put("canImport", parsed.errorRows() == 0);
    result.put(
        "validationToken",
        tokens.issue(
            "packing", principal.getName(), upload.fileHash() + ":" + upload.contentHash()));
    result.put("duplicates", duplicates(upload));
    var contracts =
        parsed.rows().stream()
            .map(PackingWorkbookParser.SourceRow::contractNo)
            .filter(s -> !s.isBlank())
            .distinct()
            .toList();
    result.put(
        "overlapContracts",
        contracts.isEmpty()
            ? List.of()
            : db.queryForList(
                "SELECT DISTINCT contract_no FROM t_packing_source_row WHERE contract_no IN"
                    + " (:contracts) ORDER BY contract_no",
                Map.of("contracts", contracts),
                String.class));
    notifications.record(
        principal.getName(),
        "packing-upload:" + upload.fileHash(),
        NotificationService.Type.FILE_UPLOAD,
        NotificationService.fileName(upload.name()) + " をアップロードし、プレビューしました（まだ保存されていません）。");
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
      Principal principal,
      HttpServletRequest request)
      throws IOException {
    request.setAttribute("notification.fileName", file.getOriginalFilename());
    Upload upload = read(file);
    var parsed = upload.parsed();
    if (!upload.fileHash().equals(previewHash))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "ファイルがプレビュー時と異なります。再度プレビューしてください");
    if (!acknowledgeReview)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "原資料として保存することを確認してください");
    tokens.verify(
        validationToken,
        "packing",
        principal.getName(),
        upload.fileHash() + ":" + upload.contentHash());
    if (parsed.errorRows() > 0)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "契約番号等にエラーがあります。Excelを修正して再度プレビューしてください");
    if (!duplicates(upload).isEmpty())
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "同じ内容のExcelは既に保存されています。既存の取込み履歴を確認してください");
    try {
      long id =
          db.queryForObject(
              """
              INSERT INTO t_packing_import_batch(file_name,file_sha256,content_sha256,sheet_name,parser_version,row_count,contract_count,review_rows,created_by,file_content,header_data)
              VALUES(:name,:file,:content,:sheet,'packing-summary-v2',:count,:contracts,:reviews,:user,:bytes,CAST(:headers AS jsonb)) RETURNING batch_id
              """,
              new MapSqlParameterSource("name", upload.name())
                  .addValue("file", upload.fileHash())
                  .addValue("content", upload.contentHash())
                  .addValue("sheet", parsed.sheetName())
                  .addValue("count", parsed.rows().size())
                  .addValue("contracts", parsed.contractCount())
                  .addValue("reviews", parsed.reviewRows())
                  .addValue("user", principal.getName())
                  .addValue("bytes", upload.bytes())
                  .addValue("headers", json.writeValueAsString(parsed.headers())),
              Long.class);
      List<MapSqlParameterSource> rows = new ArrayList<>();
      for (var row : parsed.rows())
        rows.add(
            new MapSqlParameterSource("batch", id)
                .addValue("row", row.sourceRow())
                .addValue("contract", row.contractNo())
                .addValue("equipment", row.equipmentName())
                .addValue("model", row.modelNo())
                .addValue("part", row.partName())
                .addValue("review", !row.warnings().isEmpty())
                .addValue("data", json.writeValueAsString(row)));
      db.batchUpdate(
          """
          INSERT INTO t_packing_source_row(batch_id,source_row,contract_no,equipment_name,model_no,part_name,needs_review,data)
          VALUES(:batch,:row,:contract,:equipment,:model,:part,:review,CAST(:data AS jsonb))
          """,
          rows.toArray(new MapSqlParameterSource[0]));
      notifications.record(
          principal.getName(),
          "packing-import:" + id,
          NotificationService.Type.DATA_IMPORT,
          NotificationService.fileName(upload.name()) + " の取込みが完了しました（" + rows.size() + " 行）。");
      return Map.of(
          "batchId",
          id,
          "rowCount",
          rows.size(),
          "contractCount",
          parsed.contractCount(),
          "reviewRows",
          parsed.reviewRows());
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "同じファイルの重複またはデータの競合があります。今回の保存は全て取り消しました");
    }
  }

  @GetMapping("/batches")
  public List<Map<String, Object>> batches() {
    return db.queryForList(
        "SELECT"
            + " batch_id,file_name,sheet_name,row_count,contract_count,review_rows,created_by,created_at"
            + " FROM t_packing_import_batch ORDER BY batch_id DESC LIMIT 50",
        Map.of());
  }

  @GetMapping("/batches/{id}/file")
  public ResponseEntity<byte[]> original(@PathVariable long id) {
    var rows =
        db.queryForList(
            "SELECT file_name,file_content FROM t_packing_import_batch WHERE batch_id=:id",
            Map.of("id", id));
    if (rows.isEmpty() || rows.getFirst().get("file_content") == null)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "この旧取込みには元ファイルが保存されていません");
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

  @GetMapping("/batches/{id}/rows")
  public Map<String, Object> rows(
      @PathVariable long id,
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "false") boolean reviewOnly,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size) {
    if (page < 0 || size < 1 || size > 100 || keyword.length() > 200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "検索条件・ページを確認してください");
    if (db.queryForObject(
            "SELECT count(*) FROM t_packing_import_batch WHERE batch_id=:id",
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
                : " AND (contract_no ILIKE :q OR equipment_name ILIKE :q OR model_no ILIKE :q OR"
                    + " part_name ILIKE :q)");
    long total =
        db.queryForObject("SELECT count(*) FROM t_packing_source_row" + where, params, Long.class);
    var rows =
        db.query(
            "SELECT data::text FROM t_packing_source_row"
                + where
                + " ORDER BY source_row LIMIT :limit OFFSET :offset",
            params,
            (rs, n) -> {
              try {
                return PackingSourceView.read(json, rs.getString(1));
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
            });
    return Map.of("rows", rows, "total", total, "page", page, "size", size);
  }
}
