package jp.co.tradeplatform.admin;

import jakarta.servlet.http.HttpServletRequest;
import java.security.Principal;
import java.util.Map;
import jp.co.tradeplatform.config.AccountStateFilter;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * A signed-in user changes their own password. The current password is required; wrong attempts
 * count towards the same 3-attempt lock as the login. Other sessions of the account end, this one
 * stays signed in.
 */
@RestController
public class OwnPasswordController {
  private final NamedParameterJdbcTemplate db;
  private final PasswordEncoder passwords;

  public OwnPasswordController(NamedParameterJdbcTemplate db, PasswordEncoder passwords) {
    this.db = db;
    this.passwords = passwords;
  }

  public record Change(String currentPassword, String newPassword) {}

  @PostMapping("/api/auth/password")
  // Refusals keep the counted failed attempt; every refusal happens before the password changes.
  @Transactional(rollbackFor = Exception.class, noRollbackFor = ResponseStatusException.class)
  public Map<String, Object> change(
      @RequestBody Change input, Principal user, HttpServletRequest request) throws Exception {
    if (input == null || input.currentPassword() == null || input.newPassword() == null)
      throw bad("入力内容を確認してください");
    var p = new MapSqlParameterSource("id", user.getName());
    var account =
        db.queryForMap(
            "SELECT password_hash,COALESCE(locked_until>CURRENT_TIMESTAMP,false) AS locked FROM"
                + " m_user WHERE user_id=:id FOR UPDATE",
            p);
    if (Boolean.TRUE.equals(account.get("locked")))
      throw bad("連続して3回失敗したため、3分間変更できません。しばらくしてから再度お試しください");
    if (!passwords.matches(input.currentPassword(), (String) account.get("password_hash"))) {
      db.update(
          "UPDATE m_user SET failed_count=LEAST(failed_count+1,999),locked_until=CASE WHEN"
              + " failed_count>=2 THEN CURRENT_TIMESTAMP+INTERVAL '3 minutes' ELSE NULL END WHERE"
              + " user_id=:id",
          p);
      throw bad("現在のパスワードが正しくありません");
    }
    UserManagementController.validatePassword(input.newPassword());
    if (input.newPassword().equals(input.currentPassword()))
      throw bad("現在のパスワードと異なるパスワードを入力してください");
    long authVersion =
        db.queryForObject(
            "UPDATE m_user SET"
                + " password_hash=:hash,version=version+1,auth_version=auth_version+1,failed_count=0,locked_until=NULL,must_change_password=false,updated_by=:id,updated_at=CURRENT_TIMESTAMP"
                + " WHERE user_id=:id RETURNING auth_version",
            p.addValue("hash", passwords.encode(input.newPassword())),
            Long.class);
    db.update(
        "INSERT INTO"
            + " t_user_management_audit(target_user_id,action,before_values,after_values,changed_by)"
            + " VALUES(:id,'PASSWORD_CHANGE','{}'::jsonb,'{}'::jsonb,:id)",
        p);
    // New session id for the new credentials; this session follows the new account version.
    request.changeSessionId();
    request.getSession().setAttribute(AccountStateFilter.VERSION, authVersion);
    return Map.of("ok", true);
  }

  private static ResponseStatusException bad(String message) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }
}
