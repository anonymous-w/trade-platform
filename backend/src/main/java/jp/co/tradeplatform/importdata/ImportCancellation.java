package jp.co.tradeplatform.importdata;

import java.util.Map;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Cancels a whole packing / invoice import that was made by mistake (administrators). Its rows
 * become deleted, each with a DELETE entry in the change history; rows and records entered by hand
 * that this import replaced are shown again. The workbook and the import history stay. A cancelled file can be imported
 * again. Refused when a later import already replaced rows of this one, or saved rows of the same
 * contract: adding to a contract saves only rows not yet saved, so the later import may rely on rows
 * of this one (cancel that one first).
 */
@Component
public class ImportCancellation {
  private final NamedParameterJdbcTemplate db;
  private final ContractRevisions revisions;
  private final NotificationService notifications;

  public ImportCancellation(
      NamedParameterJdbcTemplate db,
      ContractRevisions revisions,
      NotificationService notifications) {
    this.db = db;
    this.revisions = revisions;
    this.notifications = notifications;
  }

  public Map<String, Object> cancel(
      ContractRevisions.Source source, long batch, String confirmation, String actor) {
    if (!"取消".equals(confirmation)) throw WorkbookSourceSupport.bad("取消を確認してください");
    revisions.lock(source);
    var found =
        db.queryForList(
            "SELECT file_name,cancelled_at FROM "
                + source.batches()
                + " WHERE batch_id=:b FOR UPDATE",
            Map.of("b", batch));
    if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "取込み履歴がありません");
    if (found.getFirst().get("cancelled_at") != null)
      throw new ResponseStatusException(HttpStatus.CONFLICT, "この取込みは既に取り消されています");
    var later =
        db.queryForList(
            "SELECT DISTINCT superseded_by_batch FROM "
                + source.rows()
                + " WHERE batch_id=:b AND superseded_by_batch IS NOT NULL ORDER BY 1",
            Map.of("b", batch),
            Long.class);
    if (!later.isEmpty())
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "この取込みの明細の一部は、後の取込み（取込管理番号 "
              + later.stream().map(String::valueOf).reduce((a, b) -> a + "・" + b).orElse("")
              + "）で置き換えられています。先に後の取込みを取り消してください");
    // A later import of the same contract saved only the rows it did not find saved: rows of this
    // import it relies on would disappear with this one.
    String contracts =
        "SELECT contract_no FROM "
            + source.rows()
            + " WHERE batch_id=:b UNION SELECT COALESCE(overrides->>'contractNo',contract_no) FROM "
            + source.rows()
            + " WHERE batch_id=:b";
    var building =
        db.queryForList(
            "SELECT DISTINCT l.batch_id FROM "
                + source.rows()
                + " l JOIN "
                + source.batches()
                + " lb ON lb.batch_id=l.batch_id WHERE l.batch_id>:b AND lb.cancelled_at IS NULL AND"
                + " (l.contract_no IN ("
                + contracts
                + ") OR COALESCE(l.overrides->>'contractNo',l.contract_no) IN ("
                + contracts
                + ")) ORDER BY 1",
            Map.of("b", batch),
            Long.class);
    if (!building.isEmpty())
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "後の取込み（取込管理番号 "
              + building.stream().map(String::valueOf).reduce((a, b) -> a + "・" + b).orElse("")
              + "）に同じ契約の明細があります。後の取込みはこの取込みの明細を登録済みとして扱い、同じ行を保存していないことがあるため、先に後の取込みを取り消してください");
    var args = new MapSqlParameterSource("b", batch).addValue("actor", actor);
    db.query(
        "SELECT source_id FROM " + source.rows() + " WHERE batch_id=:b FOR UPDATE", args, rs -> {});
    // The same change-history entry as deleting one row on screen (business fields before the change).
    db.update(
        "INSERT INTO t_business_record_audit(record_kind,record_id,"
            + source.auditColumn()
            + ",action,record_version,before_values,after_values,changed_by) SELECT"
            + " :kind,v.source_id,v.source_id,'DELETE',v.version+1,v.data-'rawCells'-'warnings'-'errors',"
            + "v.data-'rawCells'-'warnings'-'errors',:actor FROM "
            + source.view()
            + " v WHERE v.batch_id=:b AND v.deleted_at IS NULL",
        args.addValue("kind", source.recordKind()));
    int deleted =
        db.update(
            "UPDATE "
                + source.rows()
                + " SET deleted_at=CURRENT_TIMESTAMP,deleted_by=:actor,version=version+1,"
                + "updated_by=:actor,updated_at=CURRENT_TIMESTAMP WHERE batch_id=:b AND deleted_at"
                + " IS NULL",
            args);
    int restored =
        db.update(
            "UPDATE "
                + source.rows()
                + " SET superseded_at=NULL,superseded_by_batch=NULL WHERE superseded_by_batch=:b",
            args);
    // Records entered by hand that this import replaced are shown again (RESTORE in the history).
    db.update(
        "INSERT INTO t_business_record_audit(record_kind,record_id,"
            + source.manualAuditColumn()
            + ",action,record_version,before_values,after_values,changed_by) SELECT"
            + " :manualKind,v.id,v.id,'RESTORE',v.version+1,v.fields,v.fields,:actor FROM ("
            + ContractRevisions.manualValues(source)
            + ") v WHERE v.deleted_by_import=:b AND v.deleted_at IS NOT NULL",
        args.addValue("manualKind", source.manualKind()));
    int manual =
        db.update(
            "UPDATE "
                + source.manualTable()
                + " SET deleted_at=NULL,deleted_by=NULL,deleted_by_import=NULL,version=version+1,"
                + "updated_by=:actor,updated_at=CURRENT_TIMESTAMP WHERE deleted_by_import=:b AND"
                + " deleted_at IS NOT NULL",
            args);
    db.update(
        "UPDATE "
            + source.batches()
            + " SET cancelled_at=CURRENT_TIMESTAMP,cancelled_by=:actor WHERE batch_id=:b",
        args);
    notifications.record(
        actor,
        source.kind() + "-cancel:" + batch,
        NotificationService.Type.DATA_DELETE,
        NotificationService.fileName((String) found.getFirst().get("file_name"))
            + " の取込み（取込管理番号 "
            + batch
            + "）を取り消しました（明細 "
            + deleted
            + " 行を削除"
            + (restored > 0 ? "、置き換えていた明細 " + restored + " 行を再表示" : "")
            + (manual > 0 ? "、置き換えていた手入力の記録 " + manual + " 件を復元" : "")
            + "）。");
    return Map.of(
        "batchId", batch, "deletedRows", deleted, "restoredRows", restored, "restoredManual", manual);
  }
}
