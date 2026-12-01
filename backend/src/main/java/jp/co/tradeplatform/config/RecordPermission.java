package jp.co.tradeplatform.config;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/** Ownership uses the original creator/import batch, never contract numbers or last editor. */
@Component("recordPermission")
public class RecordPermission {
  private final JdbcTemplate db;

  public RecordPermission(JdbcTemplate db) {
    this.db = db;
  }

  public boolean canEdit(Authentication auth, String kind, long id) {
    if (auth == null || !auth.isAuthenticated() || id < 1) return false;
    String record =
        switch (kind) {
          case "registration" ->
              "SELECT created_by AS owner,deleted_at FROM t_export_registration WHERE"
                  + " registration_id=?";
          // A row replaced by a later import is no longer editable, like a deleted one.
          case "source" ->
              "SELECT b.created_by AS owner,COALESCE(r.deleted_at,r.superseded_at) AS deleted_at"
                  + " FROM t_packing_source_row r JOIN t_packing_import_batch b ON"
                  + " b.batch_id=r.batch_id WHERE r.source_id=?";
          case "invoice-source" ->
              "SELECT COALESCE(r.registration_by,b.created_by) AS"
                  + " owner,COALESCE(r.deleted_at,r.superseded_at) AS deleted_at FROM"
                  + " t_invoice_source_row r LEFT JOIN t_invoice_import_batch b ON"
                  + " b.batch_id=r.batch_id WHERE r.source_id=?";
          case "deadline" ->
              "SELECT created_by AS owner,deleted_at FROM t_deadline_permit WHERE permit_id=?";
          default -> null;
        };
    if (record == null) return false;
    return Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM m_user u WHERE u.user_id=? AND u.enabled_flg AND"
                + " (u.role_code='ADMIN' OR (u.import_allowed AND EXISTS(SELECT 1 FROM ("
                + record
                + ") r WHERE r.owner=u.user_id AND r.deleted_at IS NULL))))",
            Boolean.class,
            auth.getName(),
            id));
  }
}
