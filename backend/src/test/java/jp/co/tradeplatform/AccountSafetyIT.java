package jp.co.tradeplatform;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.StreamSupport;
import jp.co.tradeplatform.backup.BackupCheckJob;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/** Own password change (forced for administrator-set passwords) and the missing-backup warning. */
class AccountSafetyIT extends ApiTestSupport {
  @Autowired BackupCheckJob backupCheck;
  @Autowired JdbcTemplate jdbc;

  private void createRaw(Client admin, String id) throws Exception {
    var body = new LinkedHashMap<String, Object>();
    body.put("userId", id);
    body.put("userName", "Synthetic " + id);
    body.put("email", null);
    body.put("roleCode", "USER");
    body.put("enabled", true);
    body.put("importAllowed", true);
    body.put("password", INITIAL_PASSWORD);
    assertThat(admin.post("/api/admin/users", body).status()).isEqualTo(200);
  }

  private static Map<String, Object> change(String current, String next) {
    return Map.of("currentPassword", current, "newPassword", next);
  }

  @Test
  void aNewAccountMustReplaceTheAdministratorsPasswordBeforeWorking() throws Exception {
    Client admin = admin();
    String id = unique("first");
    createRaw(admin, id);
    assertThat(account(admin, id).path("mustChangePassword").asBoolean()).isTrue();

    Client user = new Client();
    assertThat(user.login(id, INITIAL_PASSWORD).status()).isEqualTo(200);
    Client otherTab = new Client();
    assertThat(otherTab.login(id, INITIAL_PASSWORD).status()).isEqualTo(200);
    assertThat(user.get("/api/auth/me").body().path("mustChangePassword").asBoolean()).isTrue();
    Res blocked = user.get("/api/business-exports?type=invoice");
    assertThat(blocked.status()).isEqualTo(403);
    assertThat(blocked.body().path("code").asText()).isEqualTo("PASSWORD_CHANGE_REQUIRED");
    assertThat(user.post("/api/manual-registrations/invoice", invoice(unique("NOPE"))).status())
        .isEqualTo(403);
    assertThat(user.get("/api/notifications").status()).isEqualTo(200);

    assertThat(user.post("/api/auth/password", change("Wrong-pass-9", PASSWORD)).error())
        .contains("現在のパスワードが正しくありません");
    assertThat(user.post("/api/auth/password", change(INITIAL_PASSWORD, "short")).status())
        .isEqualTo(400);
    assertThat(user.post("/api/auth/password", change(INITIAL_PASSWORD, INITIAL_PASSWORD)).error())
        .contains("異なるパスワード");
    Res done = user.post("/api/auth/password", change(INITIAL_PASSWORD, PASSWORD));
    assertThat(done.status()).as(done.error()).isEqualTo(200);

    // This session goes on; the other one ends; only the new password signs in from now on.
    assertThat(user.get("/api/auth/me").body().path("mustChangePassword").asBoolean()).isFalse();
    assertThat(user.get("/api/business-exports?type=invoice").status()).isEqualTo(200);
    assertThat(otherTab.get("/api/business-exports?type=invoice").status()).isEqualTo(401);
    assertThat(new Client().login(id, INITIAL_PASSWORD).status()).isEqualTo(401);
    assertThat(new Client().login(id, PASSWORD).status()).isEqualTo(200);
    assertThat(account(admin, id).path("mustChangePassword").asBoolean()).isFalse();
    JsonNode history = admin.get("/api/admin/users/history?userId=" + id).body().path("rows");
    assertThat(
            StreamSupport.stream(history.spliterator(), false)
                .anyMatch(
                    r ->
                        id.equals(r.path("target_user_id").asText())
                            && "PASSWORD_CHANGE".equals(r.path("action").asText())))
        .isTrue();

    // An administrator's reset makes the owner choose a new password again.
    Res reset =
        admin.post(
            "/api/admin/users/" + id + "/password",
            Map.of(
                "password",
                "Reset-pass-3",
                "version",
                account(admin, id).path("version").asLong()));
    assertThat(reset.status()).as(reset.error()).isEqualTo(200);
    Client again = new Client();
    assertThat(again.login(id, "Reset-pass-3").status()).isEqualTo(200);
    assertThat(again.get("/api/auth/me").body().path("mustChangePassword").asBoolean()).isTrue();
  }

  @Test
  void wrongCurrentPasswordsCountTowardsTheLoginLock() throws Exception {
    Client admin = admin();
    String id = unique("guess");
    createUser(admin, id, false);
    Client user = new Client();
    assertThat(user.login(id, PASSWORD).status()).isEqualTo(200);
    for (int i = 0; i < 3; i++)
      assertThat(
              user.post("/api/auth/password", change("Guess-pass-" + i, "Other-pass-9")).status())
          .isEqualTo(400);
    assertThat(user.post("/api/auth/password", change(PASSWORD, "Other-pass-9")).error())
        .contains("3分間変更できません");
    assertThat(new Client().login(id, PASSWORD).status()).isEqualTo(401);
    assertThat(account(admin, id).path("locked").asBoolean()).isTrue();
  }

  @Test
  void administratorsAreWarnedOnceADayWhenNoBackupSucceeded() throws Exception {
    Client admin = admin();
    // A day of its own, so a reused test database cannot hold this day's notice already.
    Instant now =
        Instant.parse("2031-05-20T05:00:00Z")
            .plus(
                java.util.concurrent.ThreadLocalRandom.current().nextInt(100_000), ChronoUnit.DAYS);
    jdbc.update("DELETE FROM t_backup_run");
    assertThat(backupCheck.check(now)).isPositive();
    assertThat(backupCheck.check(now)).isPositive(); // same notice key: stored once
    JsonNode rows = admin.get("/api/notifications").body().path("rows");
    long notices =
        StreamSupport.stream(rows.spliterator(), false)
            .filter(r -> "SYSTEM".equals(r.path("type").asText()))
            .filter(r -> r.path("message").asText().contains("自動バックアップの成功記録がありません"))
            .count();
    assertThat(notices).isEqualTo(1);

    jdbc.update(
        "INSERT INTO t_backup_run(finished_at,folder,database_bytes) VALUES(?,?,?)",
        java.sql.Timestamp.from(now.minus(3, ChronoUnit.HOURS)),
        "it-backup",
        1000);
    assertThat(backupCheck.check(now)).isZero();
    // Two days later without a new backup: warned again, with the last success time.
    Instant later = now.plus(2, ChronoUnit.DAYS);
    assertThat(backupCheck.check(later)).isPositive();
    rows = admin.get("/api/notifications").body().path("rows");
    String last =
        java.time.format.DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm")
            .withZone(java.time.ZoneId.of("Asia/Tokyo"))
            .format(now.minus(3, ChronoUnit.HOURS));
    assertThat(rows.toString()).contains(last + " 以降成功していません");
  }
}
