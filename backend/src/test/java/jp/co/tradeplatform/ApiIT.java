package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * The HTTP API as the browser uses it: session login, CSRF token, permissions and the main business
 * flows, against a real PostgreSQL with all migrations. Run with
 * tests/integration/compose.backend-it.yml. Every test uses its own contract number and accounts,
 * so tests do not depend on each other.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiIT {
  private static final String PASSWORD = "Synthetic-pass-1";

  @LocalServerPort int port;
  @Autowired ObjectMapper json;

  @Value("${app.admin-user}")
  String adminUser;

  @Value("${app.admin-password}")
  String adminPassword;

  record Res(int status, JsonNode body) {
    String error() {
      return body == null ? "" : body.path("error").asText();
    }
  }

  /** One browser: keeps the session cookie and sends the CSRF token with every change. */
  final class Client {
    private final HttpClient http;

    Client() {
      var cookies = new CookieManager();
      cookies.setCookiePolicy(CookiePolicy.ACCEPT_ALL);
      http = HttpClient.newBuilder().cookieHandler(cookies).build();
    }

    Res get(String path) throws Exception {
      return send(HttpRequest.newBuilder(uri(path)).GET());
    }

    Res post(String path, Object body) throws Exception {
      return change("POST", path, body, true);
    }

    Res put(String path, Object body) throws Exception {
      return change("PUT", path, body, true);
    }

    Res delete(String path, Object body) throws Exception {
      return change("DELETE", path, body, true);
    }

    Res change(String method, String path, Object body, boolean withCsrf) throws Exception {
      var request =
          HttpRequest.newBuilder(uri(path))
              .header("Content-Type", "application/json")
              .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
      if (withCsrf) request.header("X-XSRF-TOKEN", csrf());
      return send(request);
    }

    Res login(String user, String password) throws Exception {
      String form =
          "username="
              + URLEncoder.encode(user, StandardCharsets.UTF_8)
              + "&password="
              + URLEncoder.encode(password, StandardCharsets.UTF_8);
      return send(
          HttpRequest.newBuilder(uri("/api/auth/login"))
              .header("Content-Type", "application/x-www-form-urlencoded")
              .header("X-XSRF-TOKEN", csrf())
              .POST(HttpRequest.BodyPublishers.ofString(form)));
    }

    private String csrf() throws Exception {
      return get("/api/auth/csrf").body().path("token").asText();
    }

    private URI uri(String path) {
      return URI.create("http://localhost:" + port + path);
    }

    private Res send(HttpRequest.Builder request) throws Exception {
      var response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
      String text = response.body();
      JsonNode body =
          text == null || text.isBlank() || !text.trim().matches("^[\\[{].*")
              ? null
              : json.readTree(text);
      return new Res(response.statusCode(), body);
    }
  }

  // ---- helpers ----

  private static String unique(String prefix) {
    return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
  }

  private static LocalDate today() {
    return LocalDate.now(ZoneId.of("Asia/Tokyo"));
  }

  private Client admin() throws Exception {
    Client c = new Client();
    assertThat(c.login(adminUser, adminPassword).status()).isEqualTo(200);
    return c;
  }

  private void createUser(Client admin, String id, boolean importAllowed) throws Exception {
    var body = new LinkedHashMap<String, Object>();
    body.put("userId", id);
    body.put("userName", "Synthetic " + id);
    body.put("email", null);
    body.put("roleCode", "USER");
    body.put("enabled", true);
    body.put("importAllowed", importAllowed);
    body.put("password", PASSWORD);
    assertThat(admin.post("/api/admin/users", body).status()).isEqualTo(200);
  }

  private JsonNode account(Client admin, String id) throws Exception {
    var rows = admin.get("/api/admin/users?keyword=" + id).body().path("rows");
    return StreamSupport.stream(rows.spliterator(), false)
        .filter(r -> r.path("userId").asText().equals(id))
        .findFirst()
        .orElseThrow();
  }

  private static Map<String, Object> invoice(String contract) {
    return Map.of(
        "fields",
        Map.of(
            "contractNo", contract,
            "goods", "Synthetic lathe",
            "currencyCode", "JPY",
            "quantity", "3",
            "unitPrice", "1.10"),
        "calculateTotal",
        true);
  }

  private long registerInvoice(Client c, String contract) throws Exception {
    Res res = c.post("/api/manual-registrations/invoice", invoice(contract));
    assertThat(res.status()).as(res.error()).isEqualTo(200);
    return res.body().path("id").asLong();
  }

  private JsonNode search(Client c, String type, String contract) throws Exception {
    Res res = c.get("/api/business-exports?type=" + type + "&contract=" + contract);
    assertThat(res.status()).isEqualTo(200);
    return res.body();
  }

  private long version(Client c, String kind, long id) throws Exception {
    return c.get("/api/business-records/" + kind + "/" + id).body().path("version").asLong();
  }

  // ---- tests ----

  @Test
  void anonymousRequestsNeedALogin() throws Exception {
    Client c = new Client();
    assertThat(c.get("/api/business-exports?type=invoice").status()).isEqualTo(401);
    assertThat(c.get("/api/deadlines").status()).isEqualTo(401);
    assertThat(c.get("/api/auth/csrf").status()).isEqualTo(200);
    assertThat(c.get("/actuator/health").status()).isEqualTo(200);
  }

  @Test
  void changesWithoutTheCsrfTokenAreRejectedAndSaveNothing() throws Exception {
    Client admin = admin();
    String contract = unique("CSRF");
    Res res = admin.change("POST", "/api/manual-registrations/invoice", invoice(contract), false);
    assertThat(res.status()).isEqualTo(403);
    assertThat(res.body().path("code").asText()).isEqualTo("CSRF_INVALID");
    assertThat(search(admin, "invoice", contract).path("total").asLong()).isZero();
  }

  @Test
  void threeWrongPasswordsLockTheAccountUntilAnAdministratorResetsIt() throws Exception {
    Client admin = admin();
    String id = unique("lock");
    createUser(admin, id, false);
    Client user = new Client();
    assertThat(user.login(id, "wrong-1").error()).contains("正しくありません");
    assertThat(user.login(id, "wrong-2").error()).contains("正しくありません");
    Res third = user.login(id, "wrong-3");
    assertThat(third.status()).isEqualTo(401);
    assertThat(third.error()).contains("3分間ログインできません");
    // Locked: even the right password is refused now.
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(401);
    assertThat(account(admin, id).path("locked").asBoolean()).isTrue();

    String next = "Synthetic-pass-2";
    Res reset =
        admin.post(
            "/api/admin/users/" + id + "/password",
            Map.of("password", next, "version", account(admin, id).path("version").asLong()));
    assertThat(reset.status()).as(reset.error()).isEqualTo(200);
    assertThat(user.login(id, next).status()).isEqualTo(200);
    assertThat(user.get("/api/auth/me").body().path("username").asText()).isEqualTo(id);
  }

  @Test
  void ordinaryUsersNeedTheImportPermissionAndEditOnlyTheirOwnRecords() throws Exception {
    Client admin = admin();
    String id = unique("user");
    createUser(admin, id, false);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    assertThat(user.get("/api/auth/me").body().path("permissions").size()).isZero();
    String contract = unique("PERM");
    assertThat(user.post("/api/manual-registrations/invoice", invoice(contract)).status())
        .isEqualTo(403);
    assertThat(user.get("/api/admin/users").status()).isEqualTo(403);
    assertThat(search(user, "invoice", contract).path("total").asLong()).isZero();

    JsonNode before = account(admin, id);
    var grant = new LinkedHashMap<String, Object>();
    grant.put("userName", before.path("userName").asText());
    grant.put("email", null);
    grant.put("roleCode", "USER");
    grant.put("enabled", true);
    grant.put("importAllowed", true);
    grant.put("version", before.path("version").asLong());
    Res granted = admin.put("/api/admin/users/" + id, grant);
    assertThat(granted.status()).as(granted.error()).isEqualTo(200);

    // The permission change ends existing sessions; signing in again picks it up.
    user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    assertThat(user.get("/api/auth/me").body().path("permissions").toString())
        .contains("DATA_IMPORT");
    long own = registerInvoice(user, contract);
    long other = registerInvoice(admin, unique("OTHER"));
    assertThat(user.get("/api/business-records/invoice-source/" + own).status()).isEqualTo(200);
    assertThat(user.get("/api/business-records/invoice-source/" + other).status()).isEqualTo(403);
    // Deleting and purging stay with administrators.
    Res delete = user.delete("/api/business-records/invoice-source/" + own, Map.of("version", 1));
    assertThat(delete.status()).isEqualTo(403);
  }

  @Test
  void manualInvoicesAreSearchableWithExactAmountsAndContractTotals() throws Exception {
    Client admin = admin();
    String contract = unique("AMT");
    long id = registerInvoice(admin, contract);
    JsonNode result = search(admin, "invoice", contract);
    assertThat(result.path("total").asLong()).isEqualTo(1);
    JsonNode row = result.path("rows").get(0);
    assertThat(row.path("kind").asText()).isEqualTo("invoice-source");
    assertThat(row.path("record_id").asLong()).isEqualTo(id);
    assertThat(new BigDecimal(row.path("line_amount").asText())).isEqualByComparingTo("3.30");
    JsonNode summary = result.path("summaries").get(0);
    assertThat(summary.path("contractNo").asText()).isEqualTo(contract);
    assertThat(new BigDecimal(summary.path("amount").asText())).isEqualByComparingTo("3.30");

    JsonNode detail = admin.get("/api/business-exports/details/invoice-source/" + id).body();
    assertThat(detail.path("view").asText()).isEqualTo("invoice");
    assertThat(detail.path("record").path("contract_no").asText()).isEqualTo(contract);
    // The v0.1 prototype kinds are gone (V16).
    assertThat(admin.get("/api/business-exports/details/invoice/" + id).status()).isEqualTo(404);
  }

  @Test
  void aContractCanBeRegisteredManuallyOnlyOnce() throws Exception {
    Client admin = admin();
    String contract = unique("DUP");
    var body = Map.of("contractNo", contract, "equipmentName", "Synthetic press", "quantity", "1");
    Res first = admin.post("/api/export-registrations", body);
    assertThat(first.status()).as(first.error()).isEqualTo(200);
    Res second = admin.post("/api/export-registrations", body);
    assertThat(second.status()).isEqualTo(409);
    assertThat(second.error()).contains("同じ契約番号");
    assertThat(search(admin, "packing", contract).path("total").asLong()).isEqualTo(1);
  }

  @Test
  void editsCheckTheVersionAndDeletedRecordsCanBeRestoredOrPurged() throws Exception {
    Client admin = admin();
    String contract = unique("EDIT");
    long id = registerInvoice(admin, contract);
    String path = "/api/business-records/invoice-source/" + id;
    long v1 = version(admin, "invoice-source", id);
    Res edited = admin.put(path, Map.of("version", v1, "fields", Map.of("goods", "Edited goods")));
    assertThat(edited.status()).as(edited.error()).isEqualTo(200);
    assertThat(
            search(admin, "invoice", contract).path("rows").get(0).path("equipment_name").asText())
        .isEqualTo("Edited goods");
    // A second tab still holding the old version must not overwrite the edit.
    Res stale = admin.put(path, Map.of("version", v1, "fields", Map.of("goods", "Stale goods")));
    assertThat(stale.status()).isEqualTo(409);

    Res deleted = admin.delete(path, Map.of("version", version(admin, "invoice-source", id)));
    assertThat(deleted.status()).as(deleted.error()).isEqualTo(200);
    assertThat(search(admin, "invoice", contract).path("total").asLong()).isZero();
    JsonNode bin = admin.get("/api/business-records/deleted?type=all&keyword=" + contract).body();
    assertThat(bin.path("total").asLong()).isEqualTo(1);
    long binVersion = bin.path("rows").get(0).path("version").asLong();

    Res restored = admin.post(path + "/restore", Map.of("version", binVersion));
    assertThat(restored.status()).as(restored.error()).isEqualTo(200);
    assertThat(search(admin, "invoice", contract).path("total").asLong()).isEqualTo(1);

    admin.delete(path, Map.of("version", version(admin, "invoice-source", id)));
    bin = admin.get("/api/business-records/deleted?type=all&keyword=" + contract).body();
    var selected =
        List.of(
            Map.of(
                "kind",
                "invoice-source",
                "id",
                id,
                "version",
                bin.path("rows").get(0).path("version").asLong()));
    assertThat(
            admin
                .post(
                    "/api/business-records/purge",
                    Map.of("records", selected, "confirmation", "削除"))
                .status())
        .isEqualTo(400);
    Res purged =
        admin.post(
            "/api/business-records/purge", Map.of("records", selected, "confirmation", "完全削除"));
    assertThat(purged.status()).as(purged.error()).isEqualTo(200);
    assertThat(
            admin
                .get("/api/business-records/deleted?type=all&keyword=" + contract)
                .body()
                .path("total")
                .asLong())
        .isZero();
    assertThat(admin.get("/api/business-exports/details/invoice-source/" + id).status())
        .isEqualTo(404);
  }

  @Test
  void monitorRemindersFollowTheRecordedDates() throws Exception {
    Client admin = admin();
    String contract = unique("MON");
    Res created =
        admin.post(
            "/api/manual-registrations/monitor",
            Map.of(
                "fields",
                Map.of(
                    "contractNo",
                    contract,
                    "productName",
                    "Synthetic grinder",
                    "year1Due",
                    today().minusDays(5).toString())));
    assertThat(created.status()).as(created.error()).isEqualTo(200);
    long id = created.body().path("id").asLong();

    JsonNode row = admin.get("/api/deadlines?contract=" + contract).body().path("rows").get(0);
    assertThat(row.path("deadline_status").asText()).isEqualTo("OVERDUE");
    assertThat(row.path("days_left").asInt()).isEqualTo(-5);
    assertThat(upcoming(admin)).contains(id);

    String path = "/api/business-records/deadline/" + id;
    Res future =
        admin.put(
            path,
            Map.of(
                "version",
                version(admin, "deadline", id),
                "fields",
                Map.of("year1Completed", today().plusDays(1).toString())));
    assertThat(future.status()).isEqualTo(400);
    Res done =
        admin.put(
            path,
            Map.of(
                "version",
                version(admin, "deadline", id),
                "fields",
                Map.of("year1Completed", today().toString())));
    assertThat(done.status()).as(done.error()).isEqualTo(200);
    row = admin.get("/api/deadlines?contract=" + contract).body().path("rows").get(0);
    assertThat(row.path("deadline_status").asText()).isEqualTo("DONE");
    assertThat(upcoming(admin)).doesNotContain(id);
  }

  private List<Long> upcoming(Client c) throws Exception {
    var rows = c.get("/api/deadlines/upcoming?limit=50").body().path("rows");
    return StreamSupport.stream(rows.spliterator(), false)
        .map(r -> r.path("permit_id").asLong())
        .toList();
  }

  @Test
  void relatedRecordsListOtherRecordsOfTheSameContract() throws Exception {
    Client admin = admin();
    String contract = unique("REL");
    long invoice = registerInvoice(admin, contract);
    admin.post(
        "/api/export-registrations",
        Map.of("contractNo", contract, "equipmentName", "Synthetic press", "quantity", "1"));
    JsonNode groups =
        admin
            .get("/api/related-records?contract=" + contract + "&kind=invoice-source&id=" + invoice)
            .body()
            .path("groups");
    Map<String, Long> totals = new LinkedHashMap<>();
    groups.forEach(g -> totals.put(g.path("key").asText(), g.path("total").asLong()));
    // The record itself is not listed; the manual packing registration is.
    assertThat(totals).containsEntry("invoice", 0L).containsEntry("packing", 1L);
    assertThat(admin.get("/api/related-records?contract=" + contract + "&kind=export").status())
        .isEqualTo(400);
  }

  @Test
  void searchRejectsInvalidConditions() throws Exception {
    Client admin = admin();
    assertThat(admin.get("/api/business-exports?type=orders").status()).isEqualTo(400);
    assertThat(admin.get("/api/business-exports?type=invoice&size=101").status()).isEqualTo(400);
    assertThat(admin.get("/api/business-exports?type=invoice&page=-1").status()).isEqualTo(400);
    assertThat(admin.get("/api/business-exports?type=invoice&sort=password").status())
        .isEqualTo(400);
    assertThat(admin.get("/api/business-exports?type=packing&sort=amount").status()).isEqualTo(400);
  }

  @Test
  void registrationsAreRecordedAsNotificationsOfTheirAuthor() throws Exception {
    Client admin = admin();
    String id = unique("note");
    createUser(admin, id, true);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    assertThat(user.get("/api/notifications").body().path("rows").size()).isZero();
    registerInvoice(user, unique("NOTE"));
    JsonNode rows = user.get("/api/notifications").body().path("rows");
    assertThat(rows.size()).isEqualTo(1);
    assertThat(rows.get(0).path("message").asText()).contains("インボイスを登録しました");
    assertThat(user.get("/api/notifications/unread-count").body().path("unreadCount").asLong())
        .isEqualTo(1);
  }
}
