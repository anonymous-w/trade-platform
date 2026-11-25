package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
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
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * Base for the API tests (*IT): a browser-like client (session cookie, CSRF token) against the
 * application on a random port with a real PostgreSQL. Run with
 * tests/integration/compose.backend-it.yml.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
abstract class ApiTestSupport {
  static final String PASSWORD = "Synthetic-pass-1";
  static final String INITIAL_PASSWORD = "Initial-pass-0";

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

    /** A multipart upload as the import screens send it: the workbook plus form fields. */
    Res upload(String path, String fileName, byte[] file, Map<String, String> fields)
        throws Exception {
      String boundary = "----it" + UUID.randomUUID();
      var out = new ByteArrayOutputStream();
      for (var field : fields.entrySet())
        out.writeBytes(
            ("--"
                    + boundary
                    + "\r\nContent-Disposition: form-data; name=\""
                    + field.getKey()
                    + "\"\r\n\r\n"
                    + field.getValue()
                    + "\r\n")
                .getBytes(StandardCharsets.UTF_8));
      out.writeBytes(
          ("--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\""
                  + fileName
                  + "\"\r\nContent-Type:"
                  + " application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n")
              .getBytes(StandardCharsets.UTF_8));
      out.writeBytes(file);
      out.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
      return send(
          HttpRequest.newBuilder(uri(path))
              .header("Content-Type", "multipart/form-data; boundary=" + boundary)
              .header("X-XSRF-TOKEN", csrf())
              .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray())));
    }

    /** A file download: status and raw bytes. */
    HttpResponse<byte[]> download(String path) throws Exception {
      return http.send(
          HttpRequest.newBuilder(uri(path)).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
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

  static String unique(String prefix) {
    return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
  }

  static LocalDate today() {
    return LocalDate.now(ZoneId.of("Asia/Tokyo"));
  }

  Client admin() throws Exception {
    Client c = new Client();
    assertThat(c.login(adminUser, adminPassword).status()).isEqualTo(200);
    return c;
  }

  void createUser(Client admin, String id, boolean importAllowed) throws Exception {
    var body = new LinkedHashMap<String, Object>();
    body.put("userId", id);
    body.put("userName", "Synthetic " + id);
    body.put("email", null);
    body.put("roleCode", "USER");
    body.put("enabled", true);
    body.put("importAllowed", importAllowed);
    body.put("password", INITIAL_PASSWORD);
    assertThat(admin.post("/api/admin/users", body).status()).isEqualTo(200);
    // A new account must replace the administrator's password first; tests then use PASSWORD.
    Client first = new Client();
    assertThat(first.login(id, INITIAL_PASSWORD).status()).isEqualTo(200);
    Res changed =
        first.post(
            "/api/auth/password",
            Map.of("currentPassword", INITIAL_PASSWORD, "newPassword", PASSWORD));
    assertThat(changed.status()).as(changed.error()).isEqualTo(200);
  }

  JsonNode account(Client admin, String id) throws Exception {
    var rows = admin.get("/api/admin/users?keyword=" + id).body().path("rows");
    return StreamSupport.stream(rows.spliterator(), false)
        .filter(r -> r.path("userId").asText().equals(id))
        .findFirst()
        .orElseThrow();
  }

  static Map<String, Object> invoice(String contract) {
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

  long registerInvoice(Client c, String contract) throws Exception {
    Res res = c.post("/api/manual-registrations/invoice", invoice(contract));
    assertThat(res.status()).as(res.error()).isEqualTo(200);
    return res.body().path("id").asLong();
  }

  JsonNode search(Client c, String type, String contract) throws Exception {
    Res res = c.get("/api/business-exports?type=" + type + "&contract=" + contract);
    assertThat(res.status()).isEqualTo(200);
    return res.body();
  }

  long version(Client c, String kind, long id) throws Exception {
    return c.get("/api/business-records/" + kind + "/" + id).body().path("version").asLong();
  }
}
