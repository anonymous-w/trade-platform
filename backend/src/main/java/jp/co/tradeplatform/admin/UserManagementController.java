package jp.co.tradeplatform.admin;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.*;
import java.util.regex.Pattern;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.config.AccountStateFilter;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/users")
@PreAuthorize("hasRole('ADMIN')")
public class UserManagementController {
  private final NamedParameterJdbcTemplate db;
  private final PasswordEncoder passwords;
  private final ObjectMapper json;
  private final NotificationService notifications;

  public UserManagementController(
      NamedParameterJdbcTemplate db,
      PasswordEncoder passwords,
      ObjectMapper json,
      NotificationService notifications) {
    this.db = db;
    this.passwords = passwords;
    this.json = json;
    this.notifications = notifications;
  }

  public record Input(
      String userId,
      String userName,
      String email,
      String roleCode,
      Boolean enabled,
      Boolean importAllowed,
      String password,
      Long version) {}

  public record Reset(String password, Long version) {}

  private static final String SELECT =
      "SELECT user_id AS \"userId\",user_name AS \"userName\",email,role_code AS"
          + " \"roleCode\",enabled_flg AS enabled,import_allowed AS"
          + " \"importAllowed\",version,last_login_at AS \"lastLoginAt\",locked_until AS"
          + " \"lockedUntil\",COALESCE(locked_until>CURRENT_TIMESTAMP,false) AS"
          + " locked,must_change_password AS \"mustChangePassword\",created_at AS"
          + " \"createdAt\",updated_at AS \"updatedAt\" FROM m_user";

  private static ResponseStatusException bad(String text) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
  }

  private static ResponseStatusException conflict(String text) {
    return new ResponseStatusException(HttpStatus.CONFLICT, text);
  }

  static void validatePassword(String value) {
    if (value == null
        || value.codePointCount(0, value.length()) < 8
        || !value.chars().anyMatch(c -> c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z')
        || !value.chars().anyMatch(c -> c >= '0' && c <= '9')
        || !Pattern.compile("[\\p{P}\\p{S}]").matcher(value).find()
        || value.chars().anyMatch(Character::isISOControl)) throw bad("英字・数字・記号を含む8文字以上で入力してください");
    if (value.getBytes(StandardCharsets.UTF_8).length > 72) throw bad("パスワードが長すぎます");
  }

  static void validateId(String id) {
    if (id == null || !id.matches("[A-Za-z0-9][A-Za-z0-9_.@-]{2,49}"))
      throw bad("ユーザーIDは3〜50文字の半角英数字・記号（_ . @ -）で入力してください");
  }

  private static String text(String value, int max, boolean required, String label) {
    String v = value == null ? "" : value.strip();
    if (required && v.isEmpty() || v.length() > max || v.chars().anyMatch(Character::isISOControl))
      throw bad(label + "の入力内容を確認してください");
    return v.isEmpty() ? null : v;
  }

  private void validate(Input input) {
    if (input == null) throw bad("入力内容を確認してください");
    text(input.userName(), 100, true, "氏名");
    String email = text(input.email(), 254, false, "メールアドレス");
    if (email != null && !email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"))
      throw bad("メールアドレスの形式を確認してください");
    if (!Set.of("ADMIN", "USER").contains(Objects.toString(input.roleCode(), ""))
        || input.enabled() == null) throw bad("ロール・利用状態を選択してください");
  }

  private MapSqlParameterSource params(Input input) {
    return new MapSqlParameterSource("name", text(input.userName(), 100, true, "氏名"))
        .addValue("email", text(input.email(), 254, false, "メールアドレス"))
        .addValue("role", input.roleCode())
        .addValue("enabled", input.enabled())
        .addValue("import", Boolean.TRUE.equals(input.importAllowed()));
  }

  private Map<String, Object> account(String id, boolean lock) {
    var rows =
        db.queryForList(
            (lock
                    ? "SELECT user_id,role_code,enabled_flg,import_allowed,version,auth_version"
                        + " FROM m_user"
                    : SELECT)
                + " WHERE user_id=:id"
                + (lock ? " FOR UPDATE" : ""),
            Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "ユーザーが見つかりません");
    return rows.getFirst();
  }

  private void version(Map<String, Object> account, Long version) {
    if (version == null || version < 1) throw bad("更新対象を再読込みしてください");
    if (((Number) account.get("version")).longValue() != version)
      throw conflict("他の操作で更新されています。再読込みしてください");
  }

  private void serialize(Principal actor, HttpServletRequest request) {
    db.query("SELECT pg_advisory_xact_lock(47182593)", Map.of(), rs -> {});
    var account = account(actor.getName(), true);
    Object revision =
        request.getSession(false) == null
            ? null
            : request.getSession(false).getAttribute(AccountStateFilter.VERSION);
    if (!Boolean.TRUE.equals(account.get("enabled_flg"))
        || !"ADMIN".equals(account.get("role_code"))
        || !(revision instanceof Number)
        || ((Number) revision).longValue() != ((Number) account.get("auth_version")).longValue())
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "アカウント情報が変更されました。再度ログインしてください");
  }

  private Map<String, Object> auditValues(Map<String, Object> account) {
    Map<String, Object> values = new LinkedHashMap<>();
    for (String key :
        List.of("userId", "userName", "email", "roleCode", "enabled", "importAllowed", "version"))
      values.put(key, account.get(key));
    return values;
  }

  private void audit(
      String id, String action, Map<String, Object> before, Map<String, Object> after, String actor)
      throws Exception {
    db.update(
        "INSERT INTO"
            + " t_user_management_audit(target_user_id,action,before_values,after_values,changed_by)"
            + " VALUES(:id,:action,CAST(:before AS jsonb),CAST(:after AS jsonb),:actor)",
        new MapSqlParameterSource("id", id)
            .addValue("action", action)
            .addValue("before", json.writeValueAsString(before))
            .addValue("after", json.writeValueAsString(after))
            .addValue("actor", actor));
    notifications.record(
        actor,
        "user-management:" + UUID.randomUUID(),
        NotificationService.Type.DATA_UPDATE,
        "ユーザー "
            + id
            + " の"
            + switch (action) {
              case "CREATE" -> "登録";
              case "PASSWORD_RESET" -> "パスワード再設定";
              default -> "更新";
            }
            + "が完了しました。");
  }

  @GetMapping
  public Map<String, Object> list(
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "") String role,
      @RequestParam(defaultValue = "all") String status,
      @RequestParam(defaultValue = "0") int page) {
    if (keyword.length() > 200
        || page < 0
        || !Set.of("", "ADMIN", "USER").contains(role)
        || !Set.of("all", "enabled", "disabled").contains(status)) throw bad("検索条件を確認してください");
    String where = " WHERE (user_id ILIKE :q OR user_name ILIKE :q OR COALESCE(email,'') ILIKE :q)";
    if (!role.isEmpty()) where += " AND role_code=:role";
    if (!status.equals("all")) where += " AND enabled_flg=:enabled";
    var p =
        new MapSqlParameterSource("q", SearchText.contains(keyword.strip()))
            .addValue("role", role)
            .addValue("enabled", status.equals("enabled"))
            .addValue("offset", (long) page * 20);
    return Map.of(
        "rows",
        db.queryForList(SELECT + where + " ORDER BY user_id LIMIT 20 OFFSET :offset", p),
        "total",
        db.queryForObject("SELECT count(*) FROM m_user" + where, p, Long.class));
  }

  @PostMapping
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> create(
      @RequestBody Input input, Principal actor, HttpServletRequest request) throws Exception {
    validate(input);
    validateId(input.userId());
    validatePassword(input.password());
    serialize(actor, request);
    if (Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM m_user WHERE user_id=:id)",
            Map.of("id", input.userId()),
            Boolean.class))) throw conflict("同じユーザーIDが登録されています");
    var p =
        params(input)
            .addValue("id", input.userId())
            .addValue("hash", passwords.encode(input.password()))
            .addValue("actor", actor.getName());
    db.update(
        "INSERT INTO"
            + " m_user(user_id,user_name,email,role_code,enabled_flg,import_allowed,password_hash,must_change_password,created_by,updated_by)"
            + " VALUES(:id,:name,:email,:role,:enabled,:import,:hash,true,:actor,:actor)",
        p);
    var result = account(input.userId(), false);
    audit(input.userId(), "CREATE", Map.of(), auditValues(result), actor.getName());
    return result;
  }

  @PutMapping("/{id}")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> update(
      @PathVariable String id,
      @RequestBody Input input,
      Principal actor,
      HttpServletRequest request)
      throws Exception {
    validate(input);
    if (input.userId() != null && !input.userId().equals(id)) throw bad("ユーザーIDは変更できません");
    if (input.password() != null) throw bad("パスワードは再設定操作を使用してください");
    serialize(actor, request);
    var locked = account(id, true);
    version(locked, input.version());
    boolean removesAdmin =
        "ADMIN".equals(locked.get("role_code"))
            && Boolean.TRUE.equals(locked.get("enabled_flg"))
            && (!input.enabled() || !input.roleCode().equals("ADMIN"));
    if (id.equals(actor.getName()) && (!input.enabled() || !input.roleCode().equals("ADMIN")))
      throw conflict("自分の管理者権限・利用状態は変更できません");
    if (removesAdmin
        && db.queryForObject(
                "SELECT count(*) FROM m_user WHERE role_code='ADMIN' AND enabled_flg",
                Map.of(),
                Long.class)
            <= 1) throw conflict("最後の有効な管理者は無効化・権限変更できません");
    boolean revoke =
        !input.roleCode().equals(locked.get("role_code"))
            || !input.enabled().equals(locked.get("enabled_flg"))
            || Boolean.TRUE.equals(input.importAllowed())
                != Boolean.TRUE.equals(locked.get("import_allowed"));
    var before = auditValues(account(id, false));
    db.update(
        "UPDATE m_user SET"
            + " user_name=:name,email=:email,role_code=:role,enabled_flg=:enabled,import_allowed=:import,version=version+1,auth_version=auth_version+:bump,updated_by=:actor,updated_at=CURRENT_TIMESTAMP"
            + " WHERE user_id=:id",
        params(input)
            .addValue("id", id)
            .addValue("bump", revoke ? 1 : 0)
            .addValue("actor", actor.getName()));
    var result = account(id, false);
    audit(id, "UPDATE", before, auditValues(result), actor.getName());
    return result;
  }

  @PostMapping("/{id}/password")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> reset(
      @PathVariable String id,
      @RequestBody Reset input,
      Principal actor,
      HttpServletRequest request)
      throws Exception {
    if (input == null) throw bad("入力内容を確認してください");
    validatePassword(input.password());
    serialize(actor, request);
    var locked = account(id, true);
    version(locked, input.version());
    var before = auditValues(account(id, false));
    db.update(
        "UPDATE m_user SET"
            + " password_hash=:hash,version=version+1,auth_version=auth_version+1,failed_count=0,locked_until=NULL,must_change_password=:mustChange,updated_by=:actor,updated_at=CURRENT_TIMESTAMP"
            + " WHERE user_id=:id",
        // A password set by an administrator is changed by its owner at the next sign-in.
        new MapSqlParameterSource("hash", passwords.encode(input.password()))
            .addValue("mustChange", !id.equals(actor.getName()))
            .addValue("id", id)
            .addValue("actor", actor.getName()));
    var result = account(id, false);
    audit(id, "PASSWORD_RESET", before, auditValues(result), actor.getName());
    return result;
  }

  @GetMapping("/history")
  public Map<String, Object> history(
      @RequestParam(defaultValue = "") String userId, @RequestParam(defaultValue = "0") int page) {
    if (userId.length() > 50 || page < 0) throw bad("検索条件を確認してください");
    String from =
        " FROM t_user_management_audit" + (userId.isEmpty() ? "" : " WHERE target_user_id=:id");
    var p = new MapSqlParameterSource("id", userId).addValue("offset", (long) page * 20);
    var rows =
        db.queryForList(
            "SELECT"
                + " audit_id,target_user_id,action,before_values::text,after_values::text,changed_by,changed_at"
                + from
                + " ORDER BY audit_id DESC LIMIT 20 OFFSET :offset",
            p);
    return Map.of(
        "rows", rows, "total", db.queryForObject("SELECT count(*)" + from, p, Long.class));
  }
}
