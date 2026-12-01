package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.StreamSupport;
import jp.co.tradeplatform.backup.BackupCheckJob;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/** The fixes of the 2026-11-30 logic review, through the API. */
class ReviewFixesIT extends ApiTestSupport {
  @Autowired JdbcTemplate jdbc;
  @Autowired BackupCheckJob backupCheck;
  @Autowired jp.co.tradeplatform.deadline.DeadlineReminderJob reminders;

  private static void text(Sheet s, int r, int c, String v) {
    Row row = s.getRow(r) == null ? s.createRow(r) : s.getRow(r);
    row.createCell(c).setCellValue(v);
  }

  /** A numeric cell exactly as Excel writes it (e.g. 17-digit binary floating point text). */
  private static void raw(Sheet s, int r, int c, String v) {
    XSSFRow row = (XSSFRow) (s.getRow(r) == null ? s.createRow(r) : s.getRow(r));
    row.createCell(c).getCTCell().setV(v);
  }

  /** Invoice rows: contract, quantity, unit price, line amount, contract total (raw numeric text). */
  static byte[] invoice(String[]... rows) throws Exception {
    var book = new XSSFWorkbook();
    Sheet s = book.createSheet("インボイス集計_元データ");
    String[] labels = {
      "CONTRACT\nNO", "NO", "GOODS", "Model number", "MAKER", "", "Manufacturing\ndate", "QQT（SET）",
      "UNIT PRICE (JPY)", "TOTAL (JPY)", "Contract total", "Contract"
    };
    for (int i = 0; i < labels.length; i++) if (!labels[i].isEmpty()) text(s, 2, 1 + i, labels[i]);
    for (int i = 0; i < rows.length; i++) {
      int r = 3 + i;
      text(s, r, 1, rows[i][0]);
      text(s, r, 2, String.valueOf(i + 1));
      text(s, r, 3, "Goods " + i);
      text(s, r, 4, "MODEL-" + i);
      text(s, r, 5, "Synthetic maker");
      text(s, r, 7, "2000-10");
      raw(s, r, 8, rows[i][1]);
      raw(s, r, 9, rows[i][2]);
      raw(s, r, 10, rows[i][3]);
      if (rows[i].length > 4) raw(s, r, 11, rows[i][4]);
      text(s, r, 12, "Synthetic party");
    }
    try (book) {
      var out = new ByteArrayOutputStream();
      book.write(out);
      return out.toByteArray();
    }
  }

  private static String warnings(JsonNode preview) {
    return preview.path("rows").toString();
  }

  @Test
  void invoiceAmountsThatDoNotAddUpAreMarkedForChecking() throws Exception {
    Client admin = admin();
    String ok = unique("AMT-OK"), wrong = unique("AMT-NG"), total = unique("AMT-TT");
    byte[] file =
        invoice(
            new String[] {ok, "3", "1.1", "3.3", "3.3"},
            new String[] {wrong, "1", "130000", "580000"},
            new String[] {total, "1", "100", "100", "250"},
            new String[] {total, "1", "100", "100", "250"});
    JsonNode p = admin.upload("/api/imports/invoices/preview", "amounts.xlsx", file, Map.of()).body();
    String text = warnings(p);
    assertThat(text).contains("明細金額 580000 が 数量×単価（130000）と一致しません");
    assertThat(text).contains("契約内の明細金額の合計 200 が契約総額 250 と一致しません");
    assertThat(p.path("reviewRows").asInt()).isEqualTo(3);
  }

  @Test
  void excelFloatingPointNoiseIsStoredAsExcelShowsIt() throws Exception {
    Client admin = admin();
    String k = unique("NOISE");
    byte[] file =
        invoice(new String[] {k, "1", "9065.7800000000007", "9065.7800000000007", "9065.78"});
    JsonNode p = admin.upload("/api/imports/invoices/preview", "noise.xlsx", file, Map.of()).body();
    JsonNode row = p.path("rows").get(0);
    assertThat(row.path("unitPrice").asText()).isEqualTo("9065.78");
    assertThat(row.path("total").asText()).isEqualTo("9065.78");
    // The original cell text is kept.
    assertThat(row.path("rawCells").path("J").path("value").asText()).isEqualTo("9065.7800000000007");
    assertThat(admin.upload("/api/imports/invoices", "noise.xlsx", file, ImportIT.confirm(p)).status())
        .isEqualTo(200);
    assertThat(search(admin, "invoice", k).path("summaries").get(0).path("amount").asText())
        .isEqualTo("9065.78");
  }

  @Test
  void contractNumbersThatCannotMatchOtherDataAreMarked() throws Exception {
    Client admin = admin();
    String k = unique("CN") + "\n(輸出手続きのみ）";
    JsonNode p =
        admin
            .upload(
                "/api/imports/packing/preview",
                "contract.xlsx",
                ContractRevisionIT.packing(new ContractRevisionIT.P(k, "M", "Body", 1)),
                Map.of())
            .body();
    assertThat(warnings(p)).contains("契約番号に改行・空白が含まれています");
  }

  private static Map<String, Object> registration(String contract, String equipment, String part) {
    var body = new LinkedHashMap<String, Object>();
    body.put("contractNo", contract);
    body.put("equipmentName", equipment);
    body.put("modelNo", "M");
    body.put("partName", part);
    body.put("quantity", "1");
    return body;
  }

  @Test
  void aContractCanHaveSeveralManualItemsButNotTheSameItemTwice() throws Exception {
    Client admin = admin();
    String k = unique("MAN");
    byte[] packing =
        ContractRevisionIT.packing(new ContractRevisionIT.P(k, "M", "Imported part", 1));
    JsonNode p = admin.upload("/api/imports/packing/preview", "base.xlsx", packing, Map.of()).body();
    assertThat(admin.upload("/api/imports/packing", "base.xlsx", packing, ImportIT.confirm(p)).status())
        .isEqualTo(200);
    // An item missing from the imported packing list, and a second manual item.
    Res first = admin.post("/api/export-registrations", registration(k, "Machine A", "Body"));
    assertThat(first.status()).as(first.error()).isEqualTo(200);
    Res second = admin.post("/api/export-registrations", registration(k, "Machine B", "Body"));
    assertThat(second.status()).as(second.error()).isEqualTo(200);
    // The same item again, manual or imported, is a duplicate.
    assertThat(admin.post("/api/export-registrations", registration(k, "Machine A", "Body")).status())
        .isEqualTo(409);
    assertThat(
            admin
                .post(
                    "/api/export-registrations",
                    registration(k, "Synthetic machine", "Imported part"))
                .status())
        .isEqualTo(409);
    assertThat(search(admin, "packing", k).path("total").asLong()).isEqualTo(3);
  }

  @Test
  void aMistakenImportIsCancelledAndWhatItReplacedComesBack() throws Exception {
    Client admin = admin();
    String k = unique("CANCEL");
    byte[] v1 = ContractRevisionIT.packing(new ContractRevisionIT.P(k, "OLD", "Body", 1));
    byte[] v2 = ContractRevisionIT.packing(new ContractRevisionIT.P(k, "NEW", "Body", 1));
    JsonNode p1 = admin.upload("/api/imports/packing/preview", "v1.xlsx", v1, Map.of()).body();
    long b1 =
        admin.upload("/api/imports/packing", "v1.xlsx", v1, ImportIT.confirm(p1)).body().path("batchId").asLong();
    JsonNode p2 = admin.upload("/api/imports/packing/preview", "v2.xlsx", v2, Map.of()).body();
    var replace = ImportIT.confirm(p2);
    replace.put("decisions", "{\"" + k + "\":\"REPLACE\"}");
    long b2 = admin.upload("/api/imports/packing", "v2.xlsx", v2, replace).body().path("batchId").asLong();

    // Only administrators, with the confirmation word; the older import must wait for the newer one.
    String id = unique("nocancel");
    createUser(admin, id, true);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    assertThat(user.post("/api/imports/packing/batches/" + b2 + "/cancel", Map.of("confirmation", "取消")).status())
        .isEqualTo(403);
    assertThat(admin.post("/api/imports/packing/batches/" + b2 + "/cancel", Map.of("confirmation", "x")).status())
        .isEqualTo(400);
    Res older = admin.post("/api/imports/packing/batches/" + b1 + "/cancel", Map.of("confirmation", "取消"));
    assertThat(older.status()).isEqualTo(409);
    assertThat(older.error()).contains("取込管理番号 " + b2);

    Res cancelled = admin.post("/api/imports/packing/batches/" + b2 + "/cancel", Map.of("confirmation", "取消"));
    assertThat(cancelled.status()).as(cancelled.error()).isEqualTo(200);
    assertThat(cancelled.body().path("deletedRows").asInt()).isEqualTo(1);
    assertThat(cancelled.body().path("restoredRows").asInt()).isEqualTo(1);
    JsonNode rows = search(admin, "packing", k);
    assertThat(rows.path("total").asLong()).isEqualTo(1);
    assertThat(rows.path("rows").get(0).path("model_no").asText()).isEqualTo("OLD");

    // Its rows are not offered for restoring one by one; the same file can be imported again.
    long cancelledRow =
        jdbc.queryForObject(
            "SELECT source_id FROM t_packing_source_row WHERE batch_id=?", Long.class, b2);
    assertThat(
            admin
                .post(
                    "/api/business-records/source/" + cancelledRow + "/restore",
                    Map.of("version", version(admin, "source", cancelledRow)))
                .status())
        .isEqualTo(409);
    JsonNode again = admin.upload("/api/imports/packing/preview", "v2.xlsx", v2, Map.of()).body();
    assertThat(again.path("duplicates").size()).isZero();
    assertThat(StreamSupport.stream(again.path("contracts").spliterator(), false).findFirst().orElseThrow().path("status").asText())
        .isEqualTo("CHANGED");
  }

  private Map<String, String> deadlineFields(JsonNode p, String decision) {
    var fields = new LinkedHashMap<String, String>();
    fields.put("previewToken", p.path("previewToken").asText());
    fields.put("validationToken", p.path("validationToken").asText());
    fields.put("acknowledgeReview", "true");
    fields.put("decisions", "{\"" + p.path("rows").get(0).path("data").path("sourceRow").asInt() + "\":" + decision + "}");
    return fields;
  }

  @Test
  void aCorrectedPermitNumberIsConfirmedByAPersonAndUpdatesTheSavedRecord() throws Exception {
    Client admin = admin();
    String k = unique("DLS");
    byte[] first = ImportIT.deadlines(k, "P-OLD", "", "2024年11月22日");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "d1.xlsx", first, Map.of()).body();
    assertThat(admin.upload("/api/imports/deadlines", "d1.xlsx", first, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);
    long id = admin.get("/api/deadlines?contract=" + k).body().path("rows").get(0).path("permit_id").asLong();

    // Changed on screen first: the update keeps the screen value.
    Res edit =
        admin.put(
            "/api/business-records/deadline/" + id,
            Map.of("version", version(admin, "deadline", id), "fields", Map.of("responsiblePerson", "Screen value")));
    assertThat(edit.status()).as(edit.error()).isEqualTo(200);

    byte[] corrected = ImportIT.deadlines(k, "P-NEW", "Excel person", "2024年11月22日");
    JsonNode q = admin.upload("/api/imports/deadlines/preview", "d2.xlsx", corrected, Map.of()).body();
    JsonNode row = q.path("rows").get(0);
    assertThat(row.path("status").asText()).isEqualTo("SIMILAR");
    assertThat(row.path("action").isNull()).isTrue();
    assertThat(row.path("similar").get(0).path("permitId").asLong()).isEqualTo(id);
    assertThat(row.path("similar").get(0).path("edited").asBoolean()).isTrue();
    // No silent add or overwrite: a decision is required.
    Res undecided = admin.upload("/api/imports/deadlines", "d2.xlsx", corrected, deadlineFields(q, "null"));
    assertThat(undecided.status()).isEqualTo(400);
    assertThat(undecided.error()).contains("取込方法");

    Res updated =
        admin.upload("/api/imports/deadlines", "d2.xlsx", corrected, deadlineFields(q, "\"UPDATE:" + id + "\""));
    assertThat(updated.status()).as(updated.error()).isEqualTo(200);
    assertThat(updated.body().path("updated").asInt()).isEqualTo(1);
    JsonNode rows = admin.get("/api/deadlines?contract=" + k).body().path("rows");
    assertThat(rows.size()).isEqualTo(1);
    assertThat(rows.get(0).path("permit_id").asLong()).isEqualTo(id);
    assertThat(rows.get(0).path("export_permit_no").asText()).isEqualTo("P-NEW");
    assertThat(rows.get(0).path("person_in_charge").asText()).isEqualTo("Excel person");
    assertThat(rows.get(0).path("responsible_person").asText()).isEqualTo("Screen value");

    // The corrected file is now recognised as the saved record.
    JsonNode r = admin.upload("/api/imports/deadlines/preview", "d2.xlsx", corrected, Map.of()).body();
    assertThat(r.path("rows").get(0).path("status").asText()).isEqualTo("EXISTING");
  }

  @Test
  void aSavedRecordChangedInExcelIsShownWithItsChangesAndUpdatedByDefault() throws Exception {
    Client admin = admin();
    String k = unique("DLC");
    byte[] first = ImportIT.deadlines(k, "P-" + k, "", "");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "c1.xlsx", first, Map.of()).body();
    assertThat(admin.upload("/api/imports/deadlines", "c1.xlsx", first, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);

    // The same record unchanged: skipped.
    JsonNode same = admin.upload("/api/imports/deadlines/preview", "c1b.xlsx", first, Map.of()).body();
    assertThat(same.path("rows").get(0).path("status").asText()).isEqualTo("EXISTING");
    assertThat(same.path("rows").get(0).path("action").asText()).isEqualTo("SKIP");
    assertThat(same.path("changedCount").asInt()).isZero();

    // The yearly sheet now has the completion date of the first year.
    byte[] done = ImportIT.deadlines(k, "P-" + k, "", "2024年11月22日");
    JsonNode q = admin.upload("/api/imports/deadlines/preview", "c2.xlsx", done, Map.of()).body();
    JsonNode row = q.path("rows").get(0);
    assertThat(q.path("changedCount").asInt()).isEqualTo(1);
    assertThat(row.path("status").asText()).isEqualTo("CHANGED");
    assertThat(row.path("action").asText()).isEqualTo("UPDATE");
    assertThat(row.path("changes").toString()).contains("1年目 完了日").contains("2024-11-22");
    Res updated = admin.upload("/api/imports/deadlines", "c2.xlsx", done, deadlineFields(q, "\"UPDATE\""));
    assertThat(updated.status()).as(updated.error()).isEqualTo(200);
    assertThat(admin.get("/api/deadlines?contract=" + k).body().path("rows").get(0).path("deadline_status").asText())
        .isEqualTo("DONE");

    // Rows inserted above move every record down (the year texts name their Excel rows): unchanged.
    byte[] moved;
    try (var book = new XSSFWorkbook(new java.io.ByteArrayInputStream(done))) {
      var sheet = book.getSheetAt(0);
      sheet.shiftRows(0, sheet.getLastRowNum(), 2);
      var out = new ByteArrayOutputStream();
      book.write(out);
      moved = out.toByteArray();
    }
    JsonNode m = admin.upload("/api/imports/deadlines/preview", "c2m.xlsx", moved, Map.of()).body();
    assertThat(m.path("rows").get(0).path("data").path("sourceRow").asInt())
        .isGreaterThan(q.path("rows").get(0).path("data").path("sourceRow").asInt());
    assertThat(m.path("rows").get(0).path("status").asText()).as(m.path("rows").toString()).isEqualTo("EXISTING");

    // A person without the administrator role is told, and the default stays skip.
    String id = unique("dlimp");
    createUser(admin, id, true);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    byte[] later = ImportIT.deadlines(k, "P-" + k, "Excel person", "2024年11月22日");
    JsonNode u = user.upload("/api/imports/deadlines/preview", "c3.xlsx", later, Map.of()).body();
    assertThat(u.path("rows").get(0).path("status").asText()).isEqualTo("CHANGED");
    assertThat(u.path("rows").get(0).path("action").asText()).isEqualTo("SKIP");
  }

  @Test
  void theListOfOneImportShowsTheRecordsItAddedOrUpdatedOnly() throws Exception {
    Client admin = admin();
    String k = unique("DLB");
    byte[] file = ImportIT.deadlines(k, "P-" + k, "", "2024年11月22日");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "b1.xlsx", file, Map.of()).body();
    Res first = admin.upload("/api/imports/deadlines", "b1.xlsx", file, deadlineFields(p, "\"ADD\""));
    assertThat(first.status()).as(first.error()).isEqualTo(200);
    byte[] again = ImportIT.deadlines(k, "P-" + k, "Someone", "2024年11月22日");
    JsonNode q = admin.upload("/api/imports/deadlines/preview", "b2.xlsx", again, Map.of()).body();
    Res skipped = admin.upload("/api/imports/deadlines", "b2.xlsx", again, deadlineFields(q, "\"SKIP\""));
    assertThat(skipped.status()).as(skipped.error()).isEqualTo(200);
    long added = first.body().path("importId").asLong(), none = skipped.body().path("importId").asLong();
    assertThat(admin.get("/api/deadlines?contract=" + k + "&batch=" + added).body().path("total").asLong()).isEqualTo(1);
    assertThat(admin.get("/api/deadlines?contract=" + k + "&batch=" + none).body().path("total").asLong()).isZero();
  }

  @Test
  void aMonitoringRecordUnderAContractNumberWrittenDifferentlyIsSimilar() throws Exception {
    Client admin = admin();
    String k = unique("DLN");
    byte[] file = ImportIT.deadlines(k, "P-" + k, "", "2024年11月22日");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "n1.xlsx", file, Map.of()).body();
    assertThat(admin.upload("/api/imports/deadlines", "n1.xlsx", file, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);
    String typed = k.toLowerCase(java.util.Locale.ROOT).replaceFirst("dln", "dln-");
    byte[] again = ImportIT.deadlines(typed, "P-" + k, "", "2024年11月22日");
    JsonNode q = admin.upload("/api/imports/deadlines/preview", "n2.xlsx", again, Map.of()).body();
    JsonNode row = q.path("rows").get(0);
    assertThat(row.path("status").asText()).isEqualTo("SIMILAR");
    assertThat(row.path("similar").get(0).path("contractNo").asText()).isEqualTo(k);
    assertThat(row.path("action").isNull()).isTrue();
  }

  @Test
  void anExcelRowOfADeletedRecordSaysSo() throws Exception {
    Client admin = admin();
    String k = unique("DLD");
    byte[] file = ImportIT.deadlines(k, "P-" + k, "", "2024年11月22日");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "d.xlsx", file, Map.of()).body();
    assertThat(admin.upload("/api/imports/deadlines", "d.xlsx", file, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);
    long id = admin.get("/api/deadlines?contract=" + k).body().path("rows").get(0).path("permit_id").asLong();
    assertThat(admin.delete("/api/business-records/deadline/" + id, Map.of("version", version(admin, "deadline", id))).status())
        .isEqualTo(200);
    JsonNode q = admin.upload("/api/imports/deadlines/preview", "d.xlsx", file, Map.of()).body();
    assertThat(q.path("rows").get(0).path("existingDeleted").asBoolean()).isTrue();
    assertThat(q.path("rows").get(0).path("action").asText()).isEqualTo("SKIP");
  }

  @Test
  void aFutureCompletionDateIsFlaggedAndDoesNotStopTheReminder() throws Exception {
    Client admin = admin();
    String k = unique("DLF");
    byte[] file = ImportIT.deadlines(k, "P-" + k, "", "2099年1月1日");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "f.xlsx", file, Map.of()).body();
    assertThat(p.path("rows").toString()).contains("未来の日付です");
    assertThat(admin.upload("/api/imports/deadlines", "f.xlsx", file, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);
    // The first year's deadline (2025-01-31) has passed and is not completed yet.
    assertThat(admin.get("/api/deadlines?contract=" + k).body().path("rows").get(0).path("deadline_status").asText())
        .isEqualTo("OVERDUE");
  }

  @Test
  void administratorsAreWarnedWhenNoBackupCopyReachedTheOfficePc() throws Exception {
    Instant now =
        Instant.parse("2032-03-10T05:00:00Z")
            .plus(java.util.concurrent.ThreadLocalRandom.current().nextInt(100_000), ChronoUnit.DAYS);
    jdbc.update("DELETE FROM t_backup_offsite");
    assertThat(backupCheck.checkOffsite(now)).isPositive();
    jdbc.update(
        "INSERT INTO t_backup_offsite(copied_at,folder) VALUES(?,?)",
        java.sql.Timestamp.from(now.minus(60, ChronoUnit.HOURS)),
        "20320308-123000");
    // A weekend with the office PC off is normal.
    assertThat(backupCheck.checkOffsite(now)).isZero();
    assertThat(backupCheck.checkOffsite(now.plus(1, ChronoUnit.DAYS))).isPositive();
  }

  @Test
  void reportDueDatesAndPermitExpiriesAreRemindedBeforehandOnly() throws Exception {
    Client admin = admin();
    var today = jp.co.tradeplatform.deadline.DeadlineStatus.today();
    String k = unique("RPT");
    var fields = new LinkedHashMap<String, String>();
    fields.put("contractNo", k);
    fields.put("productName", "Synthetic grinder");
    fields.put("reportDueDate", today.plusDays(10).toString());
    fields.put("validUntil", today.plusDays(5).toString());
    Res made = admin.post("/api/manual-registrations/monitor", Map.of("fields", fields));
    assertThat(made.status()).as(made.error()).isEqualTo(200);
    long id = made.body().path("id").asLong();
    String passed = unique("RPTOLD");
    fields.put("contractNo", passed);
    fields.put("reportDueDate", today.minusDays(3).toString());
    fields.put("validUntil", today.minusDays(3).toString());
    long old = admin.post("/api/manual-registrations/monitor", Map.of("fields", fields)).body().path("id").asLong();

    reminders.run();
    String find = "SELECT event_key FROM t_notification WHERE recipient_id=? AND event_key LIKE ?";
    assertThat(jdbc.queryForList(find, String.class, adminUser, "deadline-report:%:" + id + ":%"))
        .containsExactly("deadline-report:first:" + id + ":" + today.plusDays(10));
    assertThat(jdbc.queryForList(find, String.class, adminUser, "deadline-expiry:%:" + id + ":%"))
        .containsExactly("deadline-expiry:final:" + id + ":" + today.plusDays(5));
    // A date already passed is not reminded (nothing records that the report was submitted).
    assertThat(jdbc.queryForList(find, String.class, adminUser, "deadline-%:%:" + old + ":%")).isEmpty();
  }

  @Test
  void anImportedRowFlaggedForReviewCanBeMarkedAsChecked() throws Exception {
    Client admin = admin();
    String k = unique("RVW");
    // Line amount 999 is not 1 x 100: flagged for review.
    byte[] file = invoice(new String[] {k, "1", "100", "999"});
    JsonNode p = admin.upload("/api/imports/invoices/preview", "rv.xlsx", file, Map.of()).body();
    Res saved = admin.upload("/api/imports/invoices", "rv.xlsx", file, ImportIT.confirm(p));
    assertThat(saved.status()).as(saved.error()).isEqualTo(200);
    String rows = "/api/imports/invoices/batches/" + saved.body().path("batchId").asLong() + "/rows";
    JsonNode row = admin.get(rows + "?reviewOnly=true").body().path("rows").get(0);
    long id = row.path("sourceId").asLong();
    assertThat(row.path("reviewConfirmedAt").isNull()).isTrue();

    Res marked = admin.post("/api/business-records/invoice-source/" + id + "/review", Map.of("confirmed", true));
    assertThat(marked.status()).as(marked.error()).isEqualTo(200);
    assertThat(marked.body().path("reviewConfirmedBy").asText()).isEqualTo(adminUser);
    assertThat(admin.get(rows + "?reviewOnly=true").body().path("total").asLong()).isZero();
    assertThat(admin.get(rows).body().path("rows").get(0).path("reviewConfirmedBy").asText()).isEqualTo(adminUser);
    assertThat(admin.get("/api/business-records/invoice-source/" + id + "/history").body().get(0).path("action").asText())
        .isEqualTo("REVIEW");

    assertThat(admin.post("/api/business-records/invoice-source/" + id + "/review", Map.of("confirmed", false)).status())
        .isEqualTo(200);
    assertThat(admin.get(rows + "?reviewOnly=true").body().path("total").asLong()).isEqualTo(1);
  }

  @Test
  void aDeletedReminderDoesNotComeBackTheNextDay() throws Exception {
    Client admin = admin();
    String k = unique("RMD");
    // Year 1 is due on 2025-01-31 and has no completion date: overdue.
    byte[] file = ImportIT.deadlines(k, "P-" + k, "", "");
    JsonNode p = admin.upload("/api/imports/deadlines/preview", "r.xlsx", file, Map.of()).body();
    assertThat(admin.upload("/api/imports/deadlines", "r.xlsx", file, deadlineFields(p, "\"ADD\"")).status())
        .isEqualTo(200);
    long permit = admin.get("/api/deadlines?contract=" + k).body().path("rows").get(0).path("permit_id").asLong();
    String key = "deadline:overdue:" + permit + ":1:2025-01-31";
    String find = "SELECT notification_id FROM t_notification WHERE recipient_id=? AND event_key=?";

    reminders.run();
    var sent = jdbc.queryForList(find, Long.class, adminUser, key);
    assertThat(sent).hasSize(1);
    assertThat(admin.delete("/api/notifications/" + sent.getFirst(), Map.of()).status()).isEqualTo(200);

    reminders.run();
    assertThat(jdbc.queryForList(find, Long.class, adminUser, key)).isEmpty();
  }
}
