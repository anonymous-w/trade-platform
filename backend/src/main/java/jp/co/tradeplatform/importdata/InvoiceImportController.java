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
  private final ContractRevisions revisions;
  private final ImportCancellation cancellation;

  public InvoiceImportController(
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
        ContractRevisions.INVOICE, id, input == null ? null : input.confirmation(), actor.getName());
  }

  private List<ContractRevisions.Plan<InvoiceWorkbookParser.SourceRow>> plans(
      Upload u, boolean lock) {
    return revisions.plans(
        ContractRevisions.INVOICE,
        u.parsed().rows(),
        InvoiceWorkbookParser.SourceRow::contractNo,
        u.parsed().headers().values(),
        lock);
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
        "SELECT batch_id,file_name,created_at FROM t_invoice_import_batch WHERE cancelled_at IS NULL AND"
            + " (file_sha256=:f OR content_sha256=:c)",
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
    var plans = plans(u, false);
    boolean admin = request.isUserInRole("ADMIN");
    List<Map<String, Object>> contracts = new ArrayList<>();
    for (var plan : plans) contracts.add(revisions.describe(plan, user.getName(), admin));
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
    // The same file may be imported again (e.g. a contract skipped the first time): the comparison
    // per contract skips everything already saved.
    revisions.lock(ContractRevisions.INVOICE);
    var plans = plans(u, true);
    if (!revisions.token(plans).equals(stateToken))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変わりました。再度プレビューしてください");
    var actions = revisions.decide(plans, decisions, user.getName(), request.isUserInRole("ADMIN"));
    List<InvoiceWorkbookParser.SourceRow> kept = new ArrayList<>();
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
      throw WorkbookSourceSupport.bad("保存する契約がありません（全て登録済みと同じ内容か、スキップが選択されています）");
    long reviews = kept.stream().filter(r -> !r.warnings().isEmpty()).count();
    try {
      long batch =
          db.queryForObject(
              """
              INSERT INTO t_invoice_import_batch(file_name,file_sha256,content_sha256,sheet_name,parser_version,header_data,file_content,row_count,contract_count,review_rows,created_by,contract_actions,file_row_count)
              VALUES(:name,:file,:content,:sheet,'invoice-summary-v1',CAST(:headers AS jsonb),:bytes,:rows,:contracts,:reviews,:user,CAST(:actions AS jsonb),:fileRows) RETURNING batch_id
              """,
              new MapSqlParameterSource("name", u.name())
                  .addValue("file", u.fileHash())
                  .addValue("content", u.contentHash())
                  .addValue("sheet", p.sheetName())
                  .addValue("headers", json.writeValueAsString(p.headers()))
                  .addValue("bytes", u.bytes())
                  .addValue("rows", kept.size())
                  .addValue("contracts", added + replaced)
                  .addValue("reviews", reviews)
                  .addValue("user", user.getName())
                  .addValue("actions", revisions.actions(plans, actions))
                  .addValue("fileRows", p.rows().size()),
              Long.class);
      int manualReplaced = 0;
      for (var plan : plans)
        if (actions.get(plan.contractNo()) == ContractRevisions.Action.REPLACE) {
          revisions.supersede(ContractRevisions.INVOICE, plan, batch);
          manualReplaced +=
              revisions.replaceManual(ContractRevisions.INVOICE, plan, batch, user.getName());
        }
      List<MapSqlParameterSource> rows = new ArrayList<>();
      for (var r : kept)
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
          NotificationService.fileName(u.name())
              + "：インボイス原資料 "
              + rows.size()
              + " 行を保存しました（契約：追加 "
              + added
              + "・置換 "
              + replaced
              + "・スキップ "
              + skipped
              + "）"
              + (manualReplaced > 0 ? "。手入力の明細 " + manualReplaced + " 行を削除しました（復元可能）" : "")
              + "。");
      return Map.of(
          "manualReplaced",
          manualReplaced,
          "batchId",
          batch,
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
      throw new ResponseStatusException(HttpStatus.CONFLICT, "重複またはデータ競合のため、今回の保存を全て取り消しました");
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
            + " count(*) FROM t_invoice_source_row r WHERE r.batch_id=b.batch_id AND"
            + " r.superseded_at IS NOT NULL) AS superseded_rows FROM t_invoice_import_batch b"
            + (before == null ? "" : " WHERE b.batch_id<:before")
            + " ORDER BY batch_id DESC LIMIT :size",
        new MapSqlParameterSource("before", before).addValue("size", size));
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
            // "要確認のみ": the flagged rows nobody has marked as checked yet.
            + (reviewOnly ? " AND needs_review AND review_confirmed_at IS NULL" : "")
            + (keyword.isBlank()
                ? ""
                : " AND (contract_no ILIKE :q OR goods ILIKE :q OR model_no ILIKE :q OR maker ILIKE"
                    + " :q)");
    long total =
        db.queryForObject("SELECT count(*) FROM t_invoice_source_row" + where, params, Long.class);
    var rows =
        db.query(
            "SELECT source_id,superseded_by_batch,data::text,review_confirmed_at,review_confirmed_by"
                + " FROM t_invoice_source_row"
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
