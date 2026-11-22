package jp.co.tradeplatform.config;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/** Checks persisted grants, never a client-supplied role or checkbox. */
@Component("importPermission")
public class ImportPermission {
  private final JdbcTemplate db;

  public ImportPermission(JdbcTemplate db) {
    this.db = db;
  }

  public boolean allowed(Authentication authentication) {
    if (authentication == null || !authentication.isAuthenticated()) return false;
    return Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM m_user WHERE user_id=? AND enabled_flg AND"
                + " (role_code='ADMIN' OR import_allowed))",
            Boolean.class,
            authentication.getName()));
  }
}
