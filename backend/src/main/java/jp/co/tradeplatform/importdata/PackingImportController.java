package jp.co.tradeplatform.importdata;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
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
  private final ContractRevisions revisions;
  private final ImportCancellation cancellation;

  public PackingImportController(
      NamedParameterJdbcTemplate db,
      ObjectMapper json,
      NotificationService notifications,
      ImportPreviewTokens tokens,
      ContractRevisions revisions,
      ImportCancellation cancellation) {
    this.db = db;
    this.json = json;
    this.notifications = notifications;
    this.tokens = tokens;
    this.revisions = revisions;
    this.cancellation = cancellation;
  }

  public record Cancel(String confirmation) {}

  /** Cancels an import made by mistake: its rows become deleted (restorable), see ImportCancellation. */
  @PostMapping("/batches/{id}/cancel")
  @PreAuthorize("hasRole('ADMIN')")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> cancel(
      @PathVariable long id, @RequestBody Cancel input, Principal actor) {
    return cancellation.cancel(
        ContractRevisions.PACKING, id, input == null ? null : input.confirmation(), actor.getName());
  }

  private List<ContractRevisions.Plan<PackingWorkbookParser.SourceRow>> plans(
      Upload upload, boolean lock) {
    return revisions.plans(
        ContractRevisions.PACKING,
        upload.parsed().rows(),
        PackingWorkbookParser.SourceRow::contractNo,
        upload.parsed().headers().values(),
        lock);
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
        "SELECT batch_id,file_name,created_at FROM t_packing_import_batch WHERE cancelled_at IS NULL AND"
            + " (file_sha256=:f OR content_sha256=:c)",
        Map.of("f", upload.fileHash(), "c", upload.contentHash()));
  }

  private List<Map<String, Object>> viewRows(List<PackingWorkbookParser.SourceRow> rows)
      throws JacksonException {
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
    var plans = plans(upload, false);
    boolean admin = request.isUserInRole("ADMIN");
    List<Map<String, Object>> contracts = new ArrayList<>();
    for (var plan : plans) contracts.add(revisions.describe(plan, principal.getName(), admin));
    result.put("contracts", contracts);
    result.put("stateToken", revisions.token(plans));
    // A preview saves nothing, so it no longer adds a notification (only the saved import does).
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
      @RequestParam(defaultValue = "") String stateToken,
      @RequestParam(defaultValue = "") String decisions,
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
    // The same file may be imported again (e.g. a contract skipped the first time): the comparison
    // per contract skips everything already saved.
    revisions.lock(ContractRevisions.PACKING);
    var plans = plans(upload, true);
    if (!revisions.token(plans).equals(stateToken))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変わりました。再度プレビューしてください");
    var actions =
        revisions.decide(plans, decisions, principal.getName(), request.isUserInRole("ADMIN"));
    List<PackingWorkbookParser.SourceRow> kept = new ArrayList<>();
    int added = 0, replaced = 0, skipped = 0;
    for (var plan : plans)
      switch (actions.get(plan.contractNo())) {
        case ADD -> {
          added++;
          // Only the rows not saved yet: a cumulative workbook lists the earlier rows again.
          kept.addAll(ContractRevisions.rowsToSave(plan, ContractRevisions.Action.ADD));
        }
        case REPLACE -> {
          replaced++;
          kept.addAll(plan.fileRows());
        }
        case SKIP -> skipped++;
      }
    if (kept.isEmpty())
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "保存する契約がありません（全て登録済みと同じ内容か、スキップが選択されています）");
    long reviews = kept.stream().filter(r -> !r.warnings().isEmpty()).count();
    try {
      long id =
          db.queryForObject(
              """
              INSERT INTO t_packing_import_batch(file_name,file_sha256,content_sha256,sheet_name,parser_version,row_count,contract_count,review_rows,created_by,file_content,header_data,contract_actions,file_row_count)
              VALUES(:name,:file,:content,:sheet,'packing-summary-v2',:count,:contracts,:reviews,:user,:bytes,CAST(:headers AS jsonb),CAST(:actions AS jsonb),:fileRows) RETURNING batch_id
              """,
              new MapSqlParameterSource("name", upload.name())
                  .addValue("file", upload.fileHash())
                  .addValue("content", upload.contentHash())
                  .addValue("sheet", parsed.sheetName())
                  .addValue("count", kept.size())
                  .addValue("contracts", added + replaced)
                  .addValue("reviews", reviews)
                  .addValue("user", principal.getName())
                  .addValue("bytes", upload.bytes())
                  .addValue("headers", json.writeValueAsString(parsed.headers()))
                  .addValue("actions", revisions.actions(plans, actions))
                  .addValue("fileRows", parsed.rows().size()),
              Long.class);
      int manualReplaced = 0;
      for (var plan : plans)
        if (actions.get(plan.contractNo()) == ContractRevisions.Action.REPLACE) {
          revisions.supersede(ContractRevisions.PACKING, plan, id);
          manualReplaced +=
              revisions.replaceManual(ContractRevisions.PACKING, plan, id, principal.getName());
        }
      List<MapSqlParameterSource> rows = new ArrayList<>();
      for (var row : kept)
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
          NotificationService.fileName(upload.name())
              + " の取込みが完了しました（"
              + rows.size()
              + " 行。契約：追加 "
              + added
              + "・置換 "
              + replaced
              + "・スキップ "
              + skipped
              + "）"
              + (manualReplaced > 0 ? "。手入力の記録 " + manualReplaced + " 件を削除しました（復元可能）" : "")
              + "。");
      return Map.of(
          "manualReplaced",
          manualReplaced,
          "batchId",
          id,
          "rowCount",
          rows.size(),
          "contractCount",
          added + replaced,
          "reviewRows",
          reviews,
          "added",
          added,
          "replaced",
          replaced,
          "skipped",
          skipped);
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "同じファイルの重複またはデータの競合があります。今回の保存は全て取り消しました");
    }
  }

  /** The import history, newest first: 50 at a time, older ones with before=<oldest shown>. */
  @GetMapping("/batches")
  public List<Map<String, Object>> batches(
      @RequestParam(required = false) Long before, @RequestParam(defaultValue = "50") int size) {
    if (size < 1 || size > 500 || (before != null && before < 1))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "履歴の指定を確認してください");
    return db.queryForList(
        "SELECT"
            + " batch_id,file_name,sheet_name,row_count,contract_count,review_rows,created_by,created_at,file_row_count,cancelled_at,cancelled_by,(SELECT"
            + " count(*) FROM t_packing_source_row r WHERE r.batch_id=b.batch_id AND"
            + " r.superseded_at IS NOT NULL) AS superseded_rows FROM t_packing_import_batch b"
            + (before == null ? "" : " WHERE b.batch_id<:before")
            + " ORDER BY batch_id DESC LIMIT :size",
        new MapSqlParameterSource("before", before).addValue("size", size));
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
            // "要確認のみ": the flagged rows nobody has marked as checked yet.
            + (reviewOnly ? " AND needs_review AND review_confirmed_at IS NULL" : "")
            + (keyword.isBlank()
                ? ""
                : " AND (contract_no ILIKE :q OR equipment_name ILIKE :q OR model_no ILIKE :q OR"
                    + " part_name ILIKE :q)");
    long total =
        db.queryForObject("SELECT count(*) FROM t_packing_source_row" + where, params, Long.class);
    var rows =
        db.query(
            "SELECT source_id,superseded_by_batch,data::text,review_confirmed_at,review_confirmed_by"
                + " FROM t_packing_source_row"
                + where
                + " ORDER BY source_row LIMIT :limit OFFSET :offset",
            params,
            (rs, n) -> {
              try {
                var row = PackingSourceView.read(json, rs.getString("data"));
                row.put("sourceId", rs.getString("source_id"));
                // Replaced by a later import: kept here as part of this file, hidden elsewhere.
                row.put("supersededByBatch", rs.getObject("superseded_by_batch"));
                row.put("reviewConfirmedAt", rs.getObject("review_confirmed_at"));
                row.put("reviewConfirmedBy", rs.getString("review_confirmed_by"));
                return row;
              } catch (JacksonException e) {
                throw new IllegalStateException(e);
              }
            });
    return Map.of("rows", rows, "total", total, "page", page, "size", size);
  }
}
