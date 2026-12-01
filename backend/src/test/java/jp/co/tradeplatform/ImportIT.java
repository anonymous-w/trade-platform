package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

/**
 * The three Excel imports through the API: preview, confirmation, saving, duplicate and error
 * handling, and the saved data in the lists. The workbooks are generated here (synthetic data in
 * the supported layouts); no real Excel file is needed.
 */
class ImportIT extends ApiTestSupport {

  // ---- synthetic workbooks (same layouts as the parser unit tests) ----

  private static void text(Sheet s, int r, int c, String v) {
    Row row = s.getRow(r) == null ? s.createRow(r) : s.getRow(r);
    row.createCell(c).setCellValue(v);
  }

  private static void number(Sheet s, int r, int c, double v) {
    Row row = s.getRow(r) == null ? s.createRow(r) : s.getRow(r);
    row.createCell(c).setCellValue(v);
  }

  private static byte[] bytes(XSSFWorkbook book) throws Exception {
    try (book) {
      var out = new ByteArrayOutputStream();
      book.write(out);
      return out.toByteArray();
    }
  }

  /**
   * Packing list summary: header rows 3-4, data from row 5 (B:P). An empty contract is an error.
   */
  static byte[] packing(String contract, String model) throws Exception {
    var book = new XSSFWorkbook();
    Sheet s = book.createSheet("Packing Source");
    String[][] top = {
      {"1", "契約番号(CONTRACT NO)"}, {"2", "序号"}, {"3", "設備名称"}, {"8", "外寸MM"},
      {"12", "体積"}, {"13", "コンテナ"}, {"14", "出発港"}, {"15", "目的港"}
    };
    for (String[] h : top) text(s, 2, Integer.parseInt(h[0]), h[1]);
    String[][] sub = {
      {"4", "型番"},
      {"5", "分解部名称"},
      {"7", "PCS"},
      {"8", "（W)"},
      {"9", "（D)"},
      {"10", "（H)"},
      {"11", "KG"}
    };
    for (String[] h : sub) text(s, 3, Integer.parseInt(h[0]), h[1]);
    text(s, 4, 1, contract);
    text(s, 4, 3, "Synthetic machine");
    text(s, 4, 4, model);
    text(s, 4, 5, "Main body");
    text(s, 4, 6, "A1");
    number(s, 4, 7, 2);
    number(s, 4, 8, 1000);
    number(s, 4, 9, 2000);
    number(s, 4, 10, 3000);
    number(s, 4, 11, 150.5);
    number(s, 4, 12, 6);
    text(s, 4, 13, "40HQ*1");
    text(s, 4, 14, "PORT-A");
    text(s, 4, 15, "PORT-B");
    return bytes(book);
  }

  /** Invoice summary: header row 3, data from row 4. Decimals are kept exactly as stored. */
  static byte[] invoice(String contract, String goods) throws Exception {
    var book = new XSSFWorkbook();
    XSSFSheet s = book.createSheet("インボイス集計_元データ");
    String[] labels = {
      "CONTRACT\nNO",
      "NO",
      "GOODS",
      "Model number",
      "MAKER",
      "",
      "Manufacturing\ndate",
      "QQT（SET）",
      "UNIT PRICE (JPY)",
      "TOTAL (JPY)",
      "Contract total",
      "Contract"
    };
    for (int i = 0; i < labels.length; i++) if (!labels[i].isEmpty()) text(s, 2, 1 + i, labels[i]);
    text(s, 3, 1, contract);
    text(s, 3, 2, "1");
    text(s, 3, 3, goods);
    text(s, 3, 4, "MODEL-X");
    text(s, 3, 5, "Synthetic maker");
    text(s, 3, 7, "2000-10");
    String[] exact = {"2", "1250000.000123456789", "2500000.000246913578", "2500000.000246913578"};
    for (int i = 0; i < exact.length; i++) {
      XSSFRow row = s.getRow(3);
      row.createCell(8 + i).getCTCell().setV(exact[i]);
    }
    text(s, 3, 12, "Synthetic party");
    return bytes(book);
  }

  /** Deadline table (期限管理表): one record in rows 5-7, first year completed. */
  static byte[] deadlines(String contract) throws Exception {
    return deadlines(contract, "P-" + contract, "", "2024年11月22日");
  }

  /** The same layout with a chosen permit number, person in charge and year-1 completion date. */
  static byte[] deadlines(String contract, String permit, String person, String completed)
      throws Exception {
    var book = new XSSFWorkbook();
    Sheet s = book.createSheet("期限管理表");
    String[] headers = {
      "契約番号", "輸出許可番号", "役務許可番号", "商品名", "型番", "経済産業省\n輸出許可日", "有効期限",
      "貨物輸入後設置日の確認", "設置完了\n報告提出期限", "貨物B/L日付", "一年目", "二年目", "三年目", "四年目",
      "五年目", "担当者", "責任者", "条件内容"
    };
    for (int i = 0; i < headers.length; i++) text(s, 3, i + 2, headers[i]);
    text(s, 4, 2, contract);
    text(s, 4, 3, permit);
    text(s, 4, 5, "Synthetic grinder");
    text(s, 4, 6, "MODEL-D");
    text(s, 4, 7, "2024/01/05");
    text(s, 4, 12, "２０２５年１月末日");
    text(s, 5, 12, "確認完了日：\n" + completed);
    if (!person.isEmpty()) text(s, 4, 17, person);
    s.addMergedRegion(new CellRangeAddress(4, 6, 1, 1));
    text(s, 7, 1, "2");
    s.addMergedRegion(new CellRangeAddress(7, 9, 1, 1));
    return bytes(book);
  }

  /** Confirms a workbook preview with the default per-contract choices (new: add, same: skip). */
  static Map<String, String> confirm(JsonNode preview) {
    var fields = new LinkedHashMap<String, String>();
    fields.put("previewHash", preview.path("fileHash").asText());
    fields.put("validationToken", preview.path("validationToken").asText());
    fields.put("stateToken", preview.path("stateToken").asText());
    fields.put("acknowledgeReview", "true");
    return fields;
  }

  // ---- tests ----

  @Test
  void packingImportIsPreviewedConfirmedSavedAndSearchable() throws Exception {
    Client admin = admin();
    String contract = unique("PKG");
    byte[] file = packing(contract, "M-" + contract);

    Res preview = admin.upload("/api/imports/packing/preview", "packing.xlsx", file, Map.of());
    assertThat(preview.status()).as(preview.error()).isEqualTo(200);
    JsonNode p = preview.body();
    assertThat(p.path("rowCount").asInt()).isEqualTo(1);
    assertThat(p.path("errorCount").asInt()).isZero();
    assertThat(p.path("canImport").asBoolean()).isTrue();
    assertThat(p.path("duplicates").size()).isZero();
    // Preview saves nothing.
    assertThat(search(admin, "packing", contract).path("total").asLong()).isZero();

    var unconfirmed = confirm(p);
    unconfirmed.put("acknowledgeReview", "false");
    assertThat(admin.upload("/api/imports/packing", "packing.xlsx", file, unconfirmed).status())
        .isEqualTo(400);
    // A different file than the one previewed is refused.
    byte[] other = packing(contract, "M-OTHER");
    assertThat(admin.upload("/api/imports/packing", "packing.xlsx", other, confirm(p)).status())
        .isEqualTo(409);

    Res saved = admin.upload("/api/imports/packing", "packing.xlsx", file, confirm(p));
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);
    long batch = saved.body().path("batchId").asLong();
    assertThat(saved.body().path("rowCount").asInt()).isEqualTo(1);

    JsonNode row = search(admin, "packing", contract).path("rows").get(0);
    assertThat(row.path("kind").asText()).isEqualTo("source");
    assertThat(row.path("model_no").asText()).isEqualTo("M-" + contract);
    assertThat(new BigDecimal(row.path("weight_kg").asText())).isEqualByComparingTo("150.5");
    assertThat(row.path("source_batch_id").asLong()).isEqualTo(batch);

    // Detail timestamps are Japan time text (the server runs in UTC).
    JsonNode batchInfo =
        admin
            .get("/api/business-exports/details/source/" + row.path("record_id").asLong())
            .body()
            .path("sections");
    String created =
        java.util.stream.StreamSupport.stream(batchInfo.spliterator(), false)
            .filter(s -> s.path("key").asText().equals("batch"))
            .findFirst()
            .orElseThrow()
            .path("rows")
            .get(0)
            .path("created_at")
            .asText();
    // Saved just now: the text is the current Japan time (within a couple of minutes).
    var shown =
        java.time.LocalDateTime.parse(
                created, java.time.format.DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm"))
            .atZone(java.time.ZoneId.of("Asia/Tokyo"))
            .toInstant();
    assertThat(java.time.Duration.between(shown, java.time.Instant.now()).abs().toMinutes())
        .isLessThan(3);
    // The original file is kept byte for byte.
    var original = admin.download("/api/imports/packing/batches/" + batch + "/file");
    assertThat(original.statusCode()).isEqualTo(200);
    assertThat(original.body()).isEqualTo(file);

    // The same file again: shown in the preview; every contract is already saved, nothing to save.
    JsonNode again =
        admin.upload("/api/imports/packing/preview", "copy.xlsx", file, Map.of()).body();
    assertThat(again.path("duplicates").size()).isEqualTo(1);
    Res copy = admin.upload("/api/imports/packing", "copy.xlsx", file, confirm(again));
    assertThat(copy.status()).isEqualTo(400);
    assertThat(copy.error()).contains("保存する契約がありません");
    assertThat(search(admin, "packing", contract).path("total").asLong()).isEqualTo(1);
  }

  @Test
  void invoiceImportKeepsExactDecimalsAndRefusesErrorRows() throws Exception {
    Client admin = admin();
    String contract = unique("INV");
    byte[] broken = invoice("", "Goods without contract");
    JsonNode bad =
        admin.upload("/api/imports/invoices/preview", "bad.xlsx", broken, Map.of()).body();
    assertThat(bad.path("errorCount").asInt()).isEqualTo(1);
    assertThat(bad.path("canImport").asBoolean()).isFalse();
    assertThat(admin.upload("/api/imports/invoices", "bad.xlsx", broken, confirm(bad)).status())
        .isEqualTo(400);

    byte[] file = invoice(contract, "Synthetic lathe");
    JsonNode p = admin.upload("/api/imports/invoices/preview", "inv.xlsx", file, Map.of()).body();
    assertThat(p.path("errorCount").asInt()).isZero();
    Res saved = admin.upload("/api/imports/invoices", "inv.xlsx", file, confirm(p));
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);

    JsonNode result = search(admin, "invoice", contract);
    JsonNode row = result.path("rows").get(0);
    assertThat(row.path("kind").asText()).isEqualTo("invoice-source");
    assertThat(row.path("unit_price").asText()).isEqualTo("1250000.000123456789");
    assertThat(row.path("line_amount").asText()).isEqualTo("2500000.000246913578");
    assertThat(result.path("summaries").get(0).path("amount").asText())
        .isEqualTo("2500000.000246913578");
  }

  @Test
  void importsNeedTheImportPermission() throws Exception {
    Client admin = admin();
    String id = unique("noimport");
    createUser(admin, id, false);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    byte[] file = packing(unique("PERM"), "M");
    assertThat(user.upload("/api/imports/packing/preview", "p.xlsx", file, Map.of()).status())
        .isEqualTo(403);
    assertThat(user.upload("/api/imports/deadlines/preview", "d.xlsx", file, Map.of()).status())
        .isEqualTo(403);
  }

  @Test
  void deadlineImportAddsMonitorRecordsOnceAndKeepsTheFile() throws Exception {
    Client admin = admin();
    String contract = unique("DL");
    byte[] file = deadlines(contract);
    Res preview = admin.upload("/api/imports/deadlines/preview", "deadline.xlsx", file, Map.of());
    assertThat(preview.status()).as(preview.error()).isEqualTo(200);
    JsonNode p = preview.body();
    assertThat(p.path("rows").size()).isEqualTo(1);
    JsonNode entry = p.path("rows").get(0);
    assertThat(entry.path("action").asText()).isEqualTo("ADD");
    assertThat(entry.path("data").path("contractNo").asText()).isEqualTo(contract);

    var fields = new LinkedHashMap<String, String>();
    fields.put("previewToken", p.path("previewToken").asText());
    fields.put("validationToken", p.path("validationToken").asText());
    fields.put("acknowledgeReview", "true");
    fields.put("decisions", "{\"" + entry.path("data").path("sourceRow").asInt() + "\":\"ADD\"}");
    Res saved = admin.upload("/api/imports/deadlines", "deadline.xlsx", file, fields);
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);
    assertThat(saved.body().path("added").asInt()).isEqualTo(1);
    long importId = saved.body().path("importId").asLong();

    JsonNode rows = admin.get("/api/deadlines?contract=" + contract).body().path("rows");
    assertThat(rows.size()).isEqualTo(1);
    assertThat(rows.get(0).path("product_name").asText()).isEqualTo("Synthetic grinder");

    // Sending the same confirmation twice does not add the record again.
    Res repeated = admin.upload("/api/imports/deadlines", "deadline.xlsx", file, fields);
    assertThat(repeated.status()).as(repeated.error()).isEqualTo(200);
    assertThat(repeated.body().path("duplicate").asBoolean()).isTrue();
    assertThat(admin.get("/api/deadlines?contract=" + contract).body().path("total").asLong())
        .isEqualTo(1);

    // A new preview of the same file recognises the existing record.
    JsonNode next =
        admin.upload("/api/imports/deadlines/preview", "deadline.xlsx", file, Map.of()).body();
    assertThat(next.path("alreadyImported").asBoolean()).isTrue();
    assertThat(next.path("rows").get(0).path("existingId").isNull()).isFalse();

    var original = admin.download("/api/imports/deadlines/" + importId + "/file");
    assertThat(original.statusCode()).isEqualTo(200);
    assertThat(original.body()).isEqualTo(file);
  }
}
