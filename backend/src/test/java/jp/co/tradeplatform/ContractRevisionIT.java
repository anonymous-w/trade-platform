package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/**
 * Packing and invoice workbooks imported again: per contract, identical contents are skipped, a
 * corrected version replaces the saved rows (kept in the archive), another shipment is added, and
 * on-screen edits and other people's imports are protected.
 */
class ContractRevisionIT extends ApiTestSupport {

  /** One packing row: contract, model, part, quantity. */
  record P(String contract, String model, String part, int quantity) {}

  /** One invoice row: contract, goods, quantity, unit price, line amount. */
  record I(String contract, String goods, int quantity, int price, int total) {}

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

  /** Same layout as ImportIT.packing, several rows; sequence numbers restart per contract. */
  static byte[] packing(P... rows) throws Exception {
    var book = new XSSFWorkbook();
    Sheet s = book.createSheet("Packing Source");
    String[][] top = {
      {"1", "契約番号(CONTRACT NO)"}, {"2", "序号"}, {"3", "設備名称"}, {"8", "外寸MM"},
      {"12", "体積"}, {"13", "コンテナ"}, {"14", "出発港"}, {"15", "目的港"}
    };
    for (String[] h : top) text(s, 2, Integer.parseInt(h[0]), h[1]);
    String[][] sub = {
      {"4", "型番"}, {"5", "分解部名称"}, {"7", "PCS"}, {"8", "（W)"}, {"9", "（D)"}, {"10", "（H)"},
      {"11", "KG"}
    };
    for (String[] h : sub) text(s, 3, Integer.parseInt(h[0]), h[1]);
    Map<String, Integer> sequence = new LinkedHashMap<>();
    for (int i = 0; i < rows.length; i++) {
      int r = 4 + i;
      P p = rows[i];
      text(s, r, 1, p.contract());
      text(s, r, 2, String.valueOf(sequence.merge(p.contract(), 1, Integer::sum)));
      text(s, r, 3, "Synthetic machine");
      text(s, r, 4, p.model());
      text(s, r, 5, p.part());
      number(s, r, 7, p.quantity());
      number(s, r, 11, 10.5);
      text(s, r, 13, "40HQ*1");
    }
    return bytes(book);
  }

  /** Same layout as ImportIT.invoice, several rows. */
  static byte[] invoice(I... rows) throws Exception {
    var book = new XSSFWorkbook();
    Sheet s = book.createSheet("インボイス集計_元データ");
    String[] labels = {
      "CONTRACT\nNO", "NO", "GOODS", "Model number", "MAKER", "", "Manufacturing\ndate", "QQT（SET）",
      "UNIT PRICE (JPY)", "TOTAL (JPY)", "Contract total", "Contract"
    };
    for (int i = 0; i < labels.length; i++) if (!labels[i].isEmpty()) text(s, 2, 1 + i, labels[i]);
    Map<String, Integer> sequence = new LinkedHashMap<>();
    for (int i = 0; i < rows.length; i++) {
      int r = 3 + i;
      I v = rows[i];
      text(s, r, 1, v.contract());
      text(s, r, 2, String.valueOf(sequence.merge(v.contract(), 1, Integer::sum)));
      text(s, r, 3, v.goods());
      text(s, r, 4, "MODEL-X");
      text(s, r, 5, "Synthetic maker");
      text(s, r, 7, "2000-10");
      number(s, r, 8, v.quantity());
      number(s, r, 9, v.price());
      number(s, r, 10, v.total());
      text(s, r, 12, "Synthetic party");
    }
    return bytes(book);
  }

  private static JsonNode contract(JsonNode preview, String contract) {
    return StreamSupport.stream(preview.path("contracts").spliterator(), false)
        .filter(c -> c.path("contractNo").asText().equals(contract))
        .findFirst()
        .orElseThrow();
  }

  private static Map<String, String> confirm(JsonNode preview, String decisions) {
    var fields = ImportIT.confirm(preview);
    fields.put("decisions", decisions);
    return fields;
  }

  private Res saveAll(Client c, String path, String name, byte[] file, String decisions)
      throws Exception {
    Res preview = c.upload(path + "/preview", name, file, Map.of());
    assertThat(preview.status()).as(preview.error()).isEqualTo(200);
    return c.upload(path, name, file, confirm(preview.body(), decisions));
  }

  private long firstRecord(Client c, String type, String contract) throws Exception {
    return search(c, type, contract).path("rows").get(0).path("record_id").asLong();
  }

  private static Map<String, Object> registration(String contract, String part) {
    var body = new LinkedHashMap<String, Object>();
    body.put("contractNo", contract);
    body.put("equipmentName", "Synthetic machine");
    body.put("modelNo", "M");
    body.put("partName", part);
    body.put("quantity", "1");
    return body;
  }

  private Res cancel(Client c, String kind, long batch) throws Exception {
    return c.post("/api/imports/" + kind + "/batches/" + batch + "/cancel", Map.of("confirmation", "取消"));
  }

  @Test
  void anImportCannotBeCancelledWhileALaterImportOfTheContractReliesOnIt() throws Exception {
    Client admin = admin();
    String k = unique("LATER");
    Res first = saveAll(admin, "/api/imports/invoices", "l1.xlsx", invoice(new I(k, "Lathe", 1, 100, 100)), "");
    assertThat(first.status()).as(first.error()).isEqualTo(200);
    // The cumulative workbook: the saved line again plus a new one; only the new one is saved.
    Res second =
        saveAll(
            admin,
            "/api/imports/invoices",
            "l2.xlsx",
            invoice(new I(k, "Lathe", 1, 100, 100), new I(k, "Drill", 2, 50, 100)),
            "");
    assertThat(second.status()).as(second.error()).isEqualTo(200);
    assertThat(second.body().path("rowCount").asInt()).isEqualTo(1);
    long a = first.body().path("batchId").asLong(), c = second.body().path("batchId").asLong();

    Res refused = cancel(admin, "invoices", a);
    assertThat(refused.status()).isEqualTo(409);
    assertThat(refused.error()).contains(String.valueOf(c));
    assertThat(search(admin, "invoice", k).path("total").asLong()).isEqualTo(2);
    Res later = cancel(admin, "invoices", c);
    assertThat(later.status()).as(later.error()).isEqualTo(200);
    Res earlier = cancel(admin, "invoices", a);
    assertThat(earlier.status()).as(earlier.error()).isEqualTo(200);
    assertThat(search(admin, "invoice", k).path("total").asLong()).isZero();
  }

  private static Map<String, Object> handInvoice(String contract) {
    return Map.of(
        "fields",
        Map.of(
            "contractNo", contract,
            "goods", "Lathe",
            "modelNo", "MODEL-X",
            "manufacturingDate", "2000-10",
            "currencyCode", "JPY",
            "quantity", "1",
            "unitPrice", "100"),
        "calculateTotal",
        true);
  }

  @Test
  void aLineOfACancelledImportCanBeEnteredByHand() throws Exception {
    Client admin = admin();
    String k = unique("HANDC");
    Res imported = saveAll(admin, "/api/imports/invoices", "c.xlsx", invoice(new I(k, "Lathe", 1, 100, 100)), "");
    assertThat(imported.status()).as(imported.error()).isEqualTo(200);
    // The imported line exists: the same line cannot be entered by hand.
    assertThat(admin.post("/api/manual-registrations/invoice", handInvoice(k)).status()).isEqualTo(409);
    assertThat(cancel(admin, "invoices", imported.body().path("batchId").asLong()).status()).isEqualTo(200);

    Res typed = admin.post("/api/manual-registrations/invoice", handInvoice(k));
    assertThat(typed.status()).as(typed.error()).isEqualTo(200);
    long id = typed.body().path("id").asLong();
    // A deleted line entered by hand is restored, not entered twice.
    assertThat(admin.delete("/api/business-records/invoice-source/" + id, Map.of("version", version(admin, "invoice-source", id))).status())
        .isEqualTo(200);
    Res again = admin.post("/api/manual-registrations/invoice", handInvoice(k));
    assertThat(again.status()).isEqualTo(409);
    assertThat(again.error()).contains("削除済みデータから復元");
  }

  @Test
  void restoringALineEnteredByHandThatAnImportReplacedNeedsConfirmation() throws Exception {
    Client admin = admin();
    String k = unique("HANDR");
    long manual = registerInvoice(admin, k);
    byte[] file = invoice(new I(k, "Synthetic lathe", 3, 1, 3));
    Res replaced = saveAll(admin, "/api/imports/invoices", "r.xlsx", file, "{\"" + k + "\":\"REPLACE\"}");
    assertThat(replaced.status()).as(replaced.error()).isEqualTo(200);
    long batch = replaced.body().path("batchId").asLong();

    JsonNode deleted = admin.get("/api/business-records/deleted?keyword=" + k).body();
    assertThat(deleted.path("rows").get(0).path("replaced_by_import").asLong()).isEqualTo(batch);
    JsonNode meta = admin.get("/api/business-records/invoice-source/" + manual).body();
    assertThat(meta.path("replacedByImport").asLong()).isEqualTo(batch);
    long v = meta.path("version").asLong();

    Res plain = admin.post("/api/business-records/invoice-source/" + manual + "/restore", Map.of("version", v));
    assertThat(plain.status()).isEqualTo(409);
    assertThat(plain.error()).contains("重複");
    assertThat(search(admin, "invoice", k).path("total").asLong()).isEqualTo(1);
    Res confirmed =
        admin.post(
            "/api/business-records/invoice-source/" + manual + "/restore",
            Map.of("version", v, "restoreReplaced", true));
    assertThat(confirmed.status()).as(confirmed.error()).isEqualTo(200);
    assertThat(search(admin, "invoice", k).path("total").asLong()).isEqualTo(2);
  }

  @Test
  void aCumulativeWorkbookWithMoreRowsAddsOnlyTheNewOnes() throws Exception {
    Client admin = admin();
    String x = unique("GROW");
    assertThat(
            saveAll(
                    admin,
                    "/api/imports/invoices",
                    "g1.xlsx",
                    invoice(new I(x, "Lathe", 1, 100, 100), new I(x, "Drill", 2, 50, 100)),
                    "")
                .status())
        .isEqualTo(200);

    // The next cumulative workbook lists the two saved lines again plus a new one.
    byte[] grown =
        invoice(
            new I(x, "Lathe", 1, 100, 100),
            new I(x, "Drill", 2, 50, 100),
            new I(x, "Press", 1, 300, 300));
    JsonNode p = admin.upload("/api/imports/invoices/preview", "g2.xlsx", grown, Map.of()).body();
    JsonNode plan = contract(p, x);
    assertThat(plan.path("status").asText()).isEqualTo("CHANGED");
    assertThat(plan.path("addedCount").asInt()).isEqualTo(1);
    assertThat(plan.path("removedCount").asInt()).isZero();
    // Nothing saved would go missing, so adding is the default.
    assertThat(plan.path("defaultAction").asText()).isEqualTo("ADD");
    Res saved = admin.upload("/api/imports/invoices", "g2.xlsx", grown, confirm(p, ""));
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);
    assertThat(saved.body().path("rowCount").asInt()).isEqualTo(1);

    JsonNode result = search(admin, "invoice", x);
    assertThat(result.path("total").asLong()).isEqualTo(3);
    assertThat(new java.math.BigDecimal(result.path("summaries").get(0).path("amount").asText()))
        .isEqualByComparingTo("500");

    // A file with fewer rows has nothing to add: replace or skip only.
    byte[] fewer = invoice(new I(x, "Lathe", 1, 100, 100));
    JsonNode q = admin.upload("/api/imports/invoices/preview", "g3.xlsx", fewer, Map.of()).body();
    assertThat(contract(q, x).path("canAdd").asBoolean()).isFalse();
    assertThat(contract(q, x).path("defaultAction").isNull()).isTrue();
    Res add = admin.upload("/api/imports/invoices", "g3.xlsx", fewer, confirm(q, "{\"" + x + "\":\"ADD\"}"));
    assertThat(add.status()).isEqualTo(400);
    assertThat(add.error()).contains("追加する行がありません");
  }

  @Test
  void invoiceLinesEnteredByHandAreReplacedOnlyByChoiceAndComeBackWhenCancelled() throws Exception {
    Client admin = admin();
    String k = unique("HAND");
    registerInvoice(admin, k); // 3 x 1.10 = 3.30, before the workbook arrived

    byte[] file = invoice(new I(k, "Synthetic lathe", 3, 1, 3));
    JsonNode p = admin.upload("/api/imports/invoices/preview", "h.xlsx", file, Map.of()).body();
    JsonNode plan = contract(p, k);
    assertThat(plan.path("status").asText()).isEqualTo("MANUAL");
    assertThat(plan.path("manualRows").asInt()).isEqualTo(1);
    assertThat(plan.path("manualRecords").get(0).path("goods").asText()).isEqualTo("Synthetic lathe");
    assertThat(plan.path("defaultAction").isNull()).isTrue();
    // Not added silently next to the lines entered by hand.
    Res undecided = admin.upload("/api/imports/invoices", "h.xlsx", file, confirm(p, ""));
    assertThat(undecided.status()).isEqualTo(400);

    Res replaced =
        admin.upload("/api/imports/invoices", "h.xlsx", file, confirm(p, "{\"" + k + "\":\"REPLACE\"}"));
    assertThat(replaced.status()).as(replaced.error()).isEqualTo(200);
    assertThat(replaced.body().path("manualReplaced").asInt()).isEqualTo(1);
    JsonNode now = search(admin, "invoice", k);
    assertThat(now.path("total").asLong()).isEqualTo(1);
    assertThat(now.path("rows").get(0).path("kind").asText()).isEqualTo("invoice-source");
    assertThat(new java.math.BigDecimal(now.path("summaries").get(0).path("amount").asText()))
        .isEqualByComparingTo("3");
    // The line entered by hand is deleted, restorable, with a DELETE in its history.
    JsonNode deleted = admin.get("/api/business-records/deleted?keyword=" + k).body();
    assertThat(deleted.path("total").asLong()).isEqualTo(1);
    long manual = deleted.path("rows").get(0).path("id").asLong();
    assertThat(admin.get("/api/business-records/invoice-source/" + manual + "/history").body().get(0).path("action").asText())
        .isEqualTo("DELETE");

    // Cancelling the import shows the line entered by hand again.
    Res cancelled = cancel(admin, "invoices", replaced.body().path("batchId").asLong());
    assertThat(cancelled.status()).as(cancelled.error()).isEqualTo(200);
    assertThat(cancelled.body().path("restoredManual").asInt()).isEqualTo(1);
    JsonNode back = search(admin, "invoice", k);
    assertThat(back.path("total").asLong()).isEqualTo(1);
    assertThat(back.path("rows").get(0).path("record_id").asLong()).isEqualTo(manual);
    assertThat(new java.math.BigDecimal(back.path("summaries").get(0).path("amount").asText()))
        .isEqualByComparingTo("3.30");
  }

  @Test
  void packingItemsEnteredByHandNeedADecisionAndAddingKeepsThem() throws Exception {
    Client admin = admin();
    String k = unique("HANDP");
    Res manual = admin.post("/api/export-registrations", registration(k, "Spare part"));
    assertThat(manual.status()).as(manual.error()).isEqualTo(200);

    byte[] file = packing(new P(k, "M", "Body", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "hp.xlsx", file, Map.of()).body();
    JsonNode plan = contract(p, k);
    assertThat(plan.path("status").asText()).isEqualTo("MANUAL");
    assertThat(plan.path("manualRecords").get(0).path("partName").asText()).isEqualTo("Spare part");
    assertThat(admin.upload("/api/imports/packing", "hp.xlsx", file, confirm(p, "")).status())
        .isEqualTo(400);
    Res added = admin.upload("/api/imports/packing", "hp.xlsx", file, confirm(p, "{\"" + k + "\":\"ADD\"}"));
    assertThat(added.status()).as(added.error()).isEqualTo(200);
    assertThat(added.body().path("manualReplaced").asInt()).isZero();
    assertThat(search(admin, "packing", k).path("total").asLong()).isEqualTo(2);
  }

  @Test
  void aContractNumberCorrectedOnScreenIsComparedUnderTheCorrectedNumber() throws Exception {
    Client admin = admin();
    String wrong = unique("SNKX"), right = "R" + wrong;
    byte[] original = packing(new P(wrong, "M", "Body", 1), new P(wrong, "M", "Cover", 1));
    assertThat(saveAll(admin, "/api/imports/packing", "w.xlsx", original, "").status()).isEqualTo(200);
    for (var row : search(admin, "packing", wrong).path("rows")) {
      long id = row.path("record_id").asLong();
      Res fixed =
          admin.put(
              "/api/business-records/source/" + id,
              Map.of("version", version(admin, "source", id), "fields", Map.of("contractNo", right)));
      assertThat(fixed.status()).as(fixed.error()).isEqualTo(200);
    }

    // The workbook corrected the same way: the rows corrected on screen are the same rows.
    byte[] corrected = packing(new P(right, "M", "Body", 1), new P(right, "M", "Cover", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "r.xlsx", corrected, Map.of()).body();
    assertThat(contract(p, right).path("status").asText()).isEqualTo("SAME");
    // The old workbook too still matches them under the number they were imported with.
    JsonNode q = admin.upload("/api/imports/packing/preview", "w2.xlsx", original, Map.of()).body();
    assertThat(contract(q, wrong).path("status").asText()).isEqualTo("SAME");
    assertThat(search(admin, "packing", right).path("total").asLong()).isEqualTo(2);
  }

  @Test
  void aContractNumberEnteredByHandInAnotherWritingIsShownAndNeedsAChoice() throws Exception {
    Client admin = admin();
    String k = unique("NEAR");
    String typed = k.toLowerCase(java.util.Locale.ROOT).replaceFirst("near", "near-");
    Res manual = admin.post("/api/export-registrations", registration(typed, "Spare part"));
    assertThat(manual.status()).as(manual.error()).isEqualTo(200);

    byte[] file = packing(new P(k, "M", "Body", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "n.xlsx", file, Map.of()).body();
    JsonNode plan = contract(p, k);
    assertThat(plan.path("status").asText()).isEqualTo("NEW");
    assertThat(plan.path("nearContracts").get(0).path("contractNo").asText()).isEqualTo(typed);
    assertThat(plan.path("nearContracts").get(0).path("records").asInt()).isEqualTo(1);
    assertThat(plan.path("nearContracts").get(0).path("kind").asText()).isEqualTo("MANUAL");
    assertThat(plan.path("defaultAction").isNull()).isTrue();
    assertThat(admin.upload("/api/imports/packing", "n.xlsx", file, confirm(p, "")).status()).isEqualTo(400);
    Res added = admin.upload("/api/imports/packing", "n.xlsx", file, confirm(p, "{\"" + k + "\":\"ADD\"}"));
    assertThat(added.status()).as(added.error()).isEqualTo(200);
  }

  @Test
  void anImportedContractNumberWrittenDifferentlyIsShownAndNeedsAChoice() throws Exception {
    Client admin = admin();
    String k = unique("NEARI");
    assertThat(saveAll(admin, "/api/imports/packing", "i1.xlsx", packing(new P(k, "M", "Body", 1)), "").status())
        .isEqualTo(200);
    String typed = k.toLowerCase(java.util.Locale.ROOT).replaceFirst("neari", "neari-");
    byte[] file = packing(new P(typed, "M", "Body", 1), new P(typed, "M", "Cover", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "i2.xlsx", file, Map.of()).body();
    JsonNode plan = contract(p, typed);
    assertThat(plan.path("status").asText()).isEqualTo("NEW");
    assertThat(plan.path("nearContracts").get(0).path("contractNo").asText()).isEqualTo(k);
    assertThat(plan.path("nearContracts").get(0).path("records").asInt()).isEqualTo(1);
    assertThat(plan.path("nearContracts").get(0).path("kind").asText()).isEqualTo("IMPORTED");
    assertThat(plan.path("defaultAction").isNull()).isTrue();
    assertThat(admin.upload("/api/imports/packing", "i2.xlsx", file, confirm(p, "")).status()).isEqualTo(400);

    // Two writings of one number in the same file are pointed out to each other.
    String other = unique("NEARF");
    String spaced = other.substring(0, 5) + " " + other.substring(5);
    byte[] both = packing(new P(other, "M", "Body", 1), new P(spaced, "M", "Cover", 1));
    JsonNode q = admin.upload("/api/imports/packing/preview", "f.xlsx", both, Map.of()).body();
    assertThat(contract(q, other).path("nearContracts").get(0).path("kind").asText()).isEqualTo("FILE");
    assertThat(contract(q, other).path("nearContracts").get(0).path("contractNo").asText()).isEqualTo(spaced);
    assertThat(contract(q, spaced).path("defaultAction").isNull()).isTrue();
  }

  @Test
  void theImportHistoryShowsOlderImportsPageByPage() throws Exception {
    Client admin = admin();
    for (int i = 0; i < 3; i++)
      assertThat(
              saveAll(admin, "/api/imports/invoices", "h" + i + ".xlsx", invoice(new I(unique("HIST"), "Lathe", 1, 100, 100)), "")
                  .status())
          .isEqualTo(200);
    JsonNode first = admin.get("/api/imports/invoices/batches?size=2").body();
    assertThat(first.size()).isEqualTo(2);
    long oldest = first.get(1).path("batch_id").asLong();
    JsonNode older = admin.get("/api/imports/invoices/batches?size=2&before=" + oldest).body();
    assertThat(older.size()).isPositive();
    assertThat(older.get(0).path("batch_id").asLong()).isLessThan(oldest);
    assertThat(admin.get("/api/imports/invoices/batches?size=0").status()).isEqualTo(400);
  }

  @Test
  void aRowDeletedPermanentlyIsNotBroughtBackWithoutAChoice() throws Exception {
    Client admin = admin();
    String k = unique("PURGE");
    byte[] file = packing(new P(k, "M", "Body", 1), new P(k, "M", "Wrong row", 1));
    assertThat(saveAll(admin, "/api/imports/packing", "p1.xlsx", file, "").status()).isEqualTo(200);
    long wrong =
        java.util.stream.StreamSupport.stream(search(admin, "packing", k).path("rows").spliterator(), false)
            .filter(r -> r.path("part_name").asText().equals("Wrong row"))
            .findFirst()
            .orElseThrow()
            .path("record_id")
            .asLong();
    assertThat(admin.delete("/api/business-records/source/" + wrong, Map.of("version", version(admin, "source", wrong))).status())
        .isEqualTo(200);
    Res purge =
        admin.post(
            "/api/business-records/purge",
            Map.of(
                "confirmation",
                "完全削除",
                "records",
                List.of(Map.of("kind", "source", "id", wrong, "version", version(admin, "source", wrong)))));
    assertThat(purge.status()).as(purge.error()).isEqualTo(200);

    // The next cumulative workbook still lists the row and adds one: no silent default.
    byte[] next = packing(new P(k, "M", "Body", 1), new P(k, "M", "Wrong row", 1), new P(k, "M", "Cover", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "p2.xlsx", next, Map.of()).body();
    JsonNode plan = contract(p, k);
    assertThat(plan.path("purgedRows").asInt()).isEqualTo(1);
    assertThat(plan.path("defaultAction").isNull()).isTrue();
    assertThat(admin.upload("/api/imports/packing", "p2.xlsx", next, confirm(p, "")).status()).isEqualTo(400);

    // Once a person chose for the contract (here: add), later workbooks get the usual default again.
    Res added = admin.upload("/api/imports/packing", "p2.xlsx", next, confirm(p, "{\"" + k + "\":\"ADD\"}"));
    assertThat(added.status()).as(added.error()).isEqualTo(200);
    byte[] more =
        packing(
            new P(k, "M", "Body", 1),
            new P(k, "M", "Wrong row", 1),
            new P(k, "M", "Cover", 1),
            new P(k, "M", "Lid", 1));
    JsonNode q = admin.upload("/api/imports/packing/preview", "p3.xlsx", more, Map.of()).body();
    assertThat(contract(q, k).path("purgedRows").asInt()).isZero();
    assertThat(contract(q, k).path("defaultAction").asText()).isEqualTo("ADD");
  }

  @Test
  void aContractSkippedTheFirstTimeCanBeImportedFromTheSameFileLater() throws Exception {
    Client admin = admin();
    String a = unique("SKIPA"), b = unique("SKIPB");
    assertThat(saveAll(admin, "/api/imports/packing", "s1.xlsx", packing(new P(a, "M1", "Body", 1)), "").status())
        .isEqualTo(200);
    byte[] file = packing(new P(a, "M2", "Body", 1), new P(b, "M", "Body", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "s2.xlsx", file, Map.of()).body();
    Res first = admin.upload("/api/imports/packing", "s2.xlsx", file, confirm(p, "{\"" + a + "\":\"SKIP\"}"));
    assertThat(first.status()).as(first.error()).isEqualTo(200);

    // The same file again: shown as imported before, the skipped contract can still be replaced.
    JsonNode again = admin.upload("/api/imports/packing/preview", "s2.xlsx", file, Map.of()).body();
    assertThat(again.path("duplicates").size()).isEqualTo(1);
    assertThat(contract(again, a).path("status").asText()).isEqualTo("CHANGED");
    assertThat(contract(again, b).path("status").asText()).isEqualTo("SAME");
    Res second =
        admin.upload("/api/imports/packing", "s2.xlsx", file, confirm(again, "{\"" + a + "\":\"REPLACE\"}"));
    assertThat(second.status()).as(second.error()).isEqualTo(200);
    assertThat(search(admin, "packing", a).path("rows").get(0).path("model_no").asText()).isEqualTo("M2");
    assertThat(search(admin, "packing", b).path("total").asLong()).isEqualTo(1);
  }

  @Test
  void cumulativeWorkbookSkipsUnchangedContractsAndReplacesCorrectedOnes() throws Exception {
    Client admin = admin();
    String a = unique("CUM-A"), b = unique("CUM-B"), c = unique("CUM-C");
    byte[] first =
        packing(new P(a, "M-A", "Body", 1), new P(a, "M-A", "Cover", 1), new P(b, "M-B", "Body", 2));
    Res saved = saveAll(admin, "/api/imports/packing", "v1.xlsx", first, "");
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);
    long oldB = firstRecord(admin, "packing", b);

    // The next version of the cumulative workbook: A unchanged, B corrected, C new.
    byte[] second =
        packing(
            new P(a, "M-A", "Body", 1),
            new P(a, "M-A", "Cover", 1),
            new P(b, "M-B2", "Body", 2),
            new P(c, "M-C", "Body", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "v2.xlsx", second, Map.of()).body();
    assertThat(p.path("duplicates").size()).isZero();
    assertThat(contract(p, a).path("status").asText()).isEqualTo("SAME");
    assertThat(contract(p, c).path("status").asText()).isEqualTo("NEW");
    JsonNode changed = contract(p, b);
    assertThat(changed.path("status").asText()).isEqualTo("CHANGED");
    assertThat(changed.path("addedCount").asInt()).isEqualTo(1);
    assertThat(changed.path("removedCount").asInt()).isEqualTo(1);
    assertThat(changed.path("addedRows").get(0).path("modelNo").asText()).isEqualTo("M-B2");
    assertThat(changed.path("removedRows").get(0).path("modelNo").asText()).isEqualTo("M-B");

    // A changed contract needs an explicit choice; an identical one cannot be added again.
    assertThat(admin.upload("/api/imports/packing", "v2.xlsx", second, confirm(p, "")).status())
        .isEqualTo(400);
    assertThat(
            admin
                .upload(
                    "/api/imports/packing",
                    "v2.xlsx",
                    second,
                    confirm(p, "{\"" + a + "\":\"ADD\",\"" + b + "\":\"REPLACE\"}"))
                .status())
        .isEqualTo(400);

    Res replaced =
        admin.upload(
            "/api/imports/packing", "v2.xlsx", second, confirm(p, "{\"" + b + "\":\"REPLACE\"}"));
    assertThat(replaced.status()).as(replaced.error()).isEqualTo(200);
    assertThat(replaced.body().path("rowCount").asInt()).isEqualTo(2);
    assertThat(replaced.body().path("added").asInt()).isEqualTo(1);
    assertThat(replaced.body().path("replaced").asInt()).isEqualTo(1);
    assertThat(replaced.body().path("skipped").asInt()).isEqualTo(1);

    assertThat(search(admin, "packing", a).path("total").asLong()).isEqualTo(2);
    JsonNode current = search(admin, "packing", b);
    assertThat(current.path("total").asLong()).isEqualTo(1);
    assertThat(current.path("rows").get(0).path("model_no").asText()).isEqualTo("M-B2");
    assertThat(search(admin, "packing", c).path("total").asLong()).isEqualTo(1);

    // The replaced row stays in the archive, points to the new import and cannot be edited.
    JsonNode old = admin.get("/api/business-exports/details/source/" + oldB).body();
    assertThat(old.path("record").path("superseded_by_batch").asLong())
        .isEqualTo(replaced.body().path("batchId").asLong());
    Res edit =
        admin.put(
            "/api/business-records/source/" + oldB,
            Map.of(
                "version",
                version(admin, "source", oldB),
                "fields",
                Map.of("partName", "Edited")));
    assertThat(edit.status()).isEqualTo(409);
    // It is not offered for related records either.
    long newB = firstRecord(admin, "packing", b);
    JsonNode related =
        admin.get("/api/related-records?kind=source&id=" + newB + "&contract=" + b).body();
    assertThat(related.toString()).doesNotContain("\"id\":" + oldB + ",");

    // Importing the same cumulative workbook once more saves nothing new.
    JsonNode again =
        admin.upload("/api/imports/packing/preview", "v2-copy.xlsx", second, Map.of()).body();
    assertThat(again.path("duplicates").size()).isEqualTo(1);
  }

  @Test
  void anotherShipmentIsAddedAndALaterCumulativeFileMatchesBoth() throws Exception {
    Client admin = admin();
    String x = unique("SHIP");
    assertThat(
            saveAll(admin, "/api/imports/packing", "s1.xlsx", packing(new P(x, "M", "First", 1)), "")
                .status())
        .isEqualTo(200);
    byte[] second = packing(new P(x, "M", "Second", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "s2.xlsx", second, Map.of()).body();
    assertThat(contract(p, x).path("status").asText()).isEqualTo("CHANGED");
    Res added =
        admin.upload("/api/imports/packing", "s2.xlsx", second, confirm(p, "{\"" + x + "\":\"ADD\"}"));
    assertThat(added.status()).as(added.error()).isEqualTo(200);
    assertThat(search(admin, "packing", x).path("total").asLong()).isEqualTo(2);

    // A workbook listing both shipments equals what is saved: nothing to import.
    byte[] both = packing(new P(x, "M", "Second", 1), new P(x, "M", "First", 1));
    JsonNode q = admin.upload("/api/imports/packing/preview", "all.xlsx", both, Map.of()).body();
    JsonNode plan = contract(q, x);
    assertThat(plan.path("status").asText()).isEqualTo("SAME");
    assertThat(plan.path("savedBatches").size()).isEqualTo(2);
    Res none = admin.upload("/api/imports/packing", "all.xlsx", both, confirm(q, ""));
    assertThat(none.status()).isEqualTo(400);
    assertThat(none.error()).contains("保存する契約がありません");
  }

  @Test
  void replacingNeedsOwnershipOrAdminAndOnScreenEditsAreProtected() throws Exception {
    Client admin = admin();
    String first = unique("imp1"), second = unique("imp2");
    createUser(admin, first, true);
    createUser(admin, second, true);
    Client one = new Client(), two = new Client();
    assertThat(one.login(first, PASSWORD).status()).isEqualTo(200);
    assertThat(two.login(second, PASSWORD).status()).isEqualTo(200);
    String k = unique("OWN");
    assertThat(
            saveAll(one, "/api/imports/packing", "o1.xlsx", packing(new P(k, "M1", "Body", 1)), "")
                .status())
        .isEqualTo(200);
    byte[] corrected = packing(new P(k, "M2", "Body", 1));
    String replace = "{\"" + k + "\":\"REPLACE\"}";

    // Someone else's import: only an administrator may replace it.
    JsonNode other = two.upload("/api/imports/packing/preview", "o2.xlsx", corrected, Map.of()).body();
    assertThat(contract(other, k).path("canReplace").asBoolean()).isFalse();
    assertThat(two.upload("/api/imports/packing", "o2.xlsx", corrected, confirm(other, replace)).status())
        .isEqualTo(403);

    // Edited on screen: the comparison shows it, and only an administrator may replace.
    long row = firstRecord(one, "packing", k);
    Res edit =
        one.put(
            "/api/business-records/source/" + row,
            Map.of("version", version(one, "source", row), "fields", Map.of("partName", "Fixed")));
    assertThat(edit.status()).as(edit.error()).isEqualTo(200);
    JsonNode own = one.upload("/api/imports/packing/preview", "o2.xlsx", corrected, Map.of()).body();
    assertThat(contract(own, k).path("status").asText()).isEqualTo("EDITED");
    assertThat(contract(own, k).path("editedRows").asInt()).isEqualTo(1);
    assertThat(one.upload("/api/imports/packing", "o2.xlsx", corrected, confirm(own, replace)).status())
        .isEqualTo(403);

    // A preview made before a change on screen cannot be saved.
    JsonNode stale =
        admin.upload("/api/imports/packing/preview", "o2.xlsx", corrected, Map.of()).body();
    assertThat(
            one.put(
                    "/api/business-records/source/" + row,
                    Map.of(
                        "version",
                        version(one, "source", row),
                        "fields",
                        Map.of("partName", "Fixed again")))
                .status())
        .isEqualTo(200);
    assertThat(admin.upload("/api/imports/packing", "o2.xlsx", corrected, confirm(stale, replace)).status())
        .isEqualTo(409);

    JsonNode fresh =
        admin.upload("/api/imports/packing/preview", "o2.xlsx", corrected, Map.of()).body();
    assertThat(contract(fresh, k).path("canReplace").asBoolean()).isTrue();
    Res done = admin.upload("/api/imports/packing", "o2.xlsx", corrected, confirm(fresh, replace));
    assertThat(done.status()).as(done.error()).isEqualTo(200);
    JsonNode rows = search(admin, "packing", k);
    assertThat(rows.path("total").asLong()).isEqualTo(1);
    assertThat(rows.path("rows").get(0).path("model_no").asText()).isEqualTo("M2");
  }

  @Test
  void aReplacedInvoiceIsNotCountedTwiceAndManualLinesStay() throws Exception {
    Client admin = admin();
    String k = unique("INVREV");
    assertThat(
            saveAll(
                    admin,
                    "/api/imports/invoices",
                    "i1.xlsx",
                    invoice(new I(k, "Lathe", 1, 100, 100)),
                    "")
                .status())
        .isEqualTo(200);
    registerInvoice(admin, k); // 3 x 1.10 = 3.30, entered by hand

    byte[] corrected = invoice(new I(k, "Lathe", 1, 150, 150));
    JsonNode p = admin.upload("/api/imports/invoices/preview", "i2.xlsx", corrected, Map.of()).body();
    JsonNode plan = contract(p, k);
    assertThat(plan.path("status").asText()).isEqualTo("CHANGED");
    assertThat(plan.path("savedRows").asInt()).isEqualTo(1);
    assertThat(plan.path("manualRows").asInt()).isEqualTo(1);
    Res saved =
        admin.upload(
            "/api/imports/invoices", "i2.xlsx", corrected, confirm(p, "{\"" + k + "\":\"REPLACE\"}"));
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);

    JsonNode result = search(admin, "invoice", k);
    assertThat(result.path("total").asLong()).isEqualTo(2);
    assertThat(new java.math.BigDecimal(result.path("summaries").get(0).path("amount").asText()))
        .isEqualByComparingTo("153.30");
    List<String> amounts =
        StreamSupport.stream(result.path("rows").spliterator(), false)
            .map(
                r ->
                    new java.math.BigDecimal(r.path("line_amount").asText())
                        .stripTrailingZeros()
                        .toPlainString())
            .sorted()
            .toList();
    assertThat(amounts).containsExactly("150", "3.3");
  }
}
