package jp.co.tradeplatform.export;

import java.util.*;
import jp.co.tradeplatform.deadline.DeadlineStatus;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Records whose contract number is exactly the same (after trimming spaces) as the given one. This
 * is a reference list only: no link between the records is inferred or stored.
 */
@RestController
@RequestMapping("/api/related-records")
public class RelatedRecordsController {
  private static final int SHOWN = 5;
  private final NamedParameterJdbcTemplate db;

  public RelatedRecordsController(NamedParameterJdbcTemplate db) {
    this.db = db;
  }

  private record Group(String key, String label, String countSql, String rowsSql) {}

  private static final List<Group> GROUPS =
      List.of(
          new Group(
              "invoice",
              "インボイス",
              "SELECT count(*) FROM v_invoice_source_row r WHERE r.deleted_at IS NULL AND"
                  + " r.superseded_at IS NULL AND btrim(r.contract_no)=:contract AND NOT (:kind='invoice-source' AND"
                  + " r.source_id=:id)",
              "SELECT 'invoice-source' AS kind,r.source_id AS id,r.goods AS title,r.model_no AS"
                  + " model,r.maker AS detail FROM v_invoice_source_row r WHERE r.deleted_at IS"
                  + " NULL AND r.superseded_at IS NULL AND btrim(r.contract_no)=:contract AND NOT"
                  + " (:kind='invoice-source' AND"
                  + " r.source_id=:id) ORDER BY r.batch_id NULLS LAST,r.source_row,r.source_id"
                  + " LIMIT "
                  + SHOWN),
          new Group(
              "packing",
              "パッキングリスト",
              "SELECT (SELECT count(*) FROM v_packing_source_row r WHERE r.deleted_at IS NULL AND"
                  + " r.superseded_at IS NULL AND btrim(r.contract_no)=:contract AND NOT (:kind='source' AND"
                  + " r.source_id=:id))+(SELECT count(*) FROM t_export_registration m WHERE"
                  + " m.deleted_at IS NULL AND btrim(m.contract_no)=:contract AND NOT"
                  + " (:kind='registration' AND m.registration_id=:id))",
              "SELECT * FROM (SELECT 'source' AS kind,r.source_id AS id,r.equipment_name AS"
                  + " title,r.model_no AS model,r.part_name AS detail,0 AS origin,r.source_row AS"
                  + " seq FROM v_packing_source_row r WHERE r.deleted_at IS NULL AND"
                  + " r.superseded_at IS NULL AND btrim(r.contract_no)=:contract AND NOT (:kind='source' AND r.source_id=:id)"
                  + " UNION ALL SELECT"
                  + " 'registration',m.registration_id,m.equipment_name,m.model_no,m.part_name,1,m.registration_id::int"
                  + " FROM t_export_registration m WHERE m.deleted_at IS NULL AND"
                  + " btrim(m.contract_no)=:contract AND NOT (:kind='registration' AND"
                  + " m.registration_id=:id)) x ORDER BY origin,seq,id LIMIT "
                  + SHOWN),
          new Group(
              "monitor",
              "5年間監視",
              "SELECT count(*) FROM v_deadline_permit p WHERE p.deleted_at IS NULL AND"
                  + " btrim(p.contract_no)=:contract AND NOT (:kind='deadline' AND"
                  + " p.permit_id=:id)",
              "SELECT 'deadline' AS kind,p.permit_id AS id,p.product_name AS title,p.model_no AS"
                  + " model,p.export_permit_no AS detail,"
                  + DeadlineStatus.STATUS_SQL
                  + " AS deadline_status "
                  + "FROM v_deadline_permit p"
                  + DeadlineStatus.LATERAL_SQL
                  + " WHERE p.deleted_at IS NULL AND btrim(p.contract_no)=:contract AND NOT"
                  + " (:kind='deadline' AND p.permit_id=:id) ORDER BY p.permit_id LIMIT "
                  + SHOWN));

  @GetMapping
  public Map<String, Object> related(
      @RequestParam String contract,
      @RequestParam(defaultValue = "") String kind,
      @RequestParam(defaultValue = "0") long id) {
    String value = contract.strip();
    if (value.isEmpty()
        || value.length() > 200
        || !Set.of("", "invoice-source", "source", "registration", "deadline").contains(kind))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "契約番号を確認してください");
    var today = DeadlineStatus.today();
    Map<String, Object> args =
        Map.of(
            "contract",
            value,
            "kind",
            kind,
            "id",
            id,
            "today",
            today,
            "soon",
            today.plusDays(DeadlineStatus.SOON_DAYS));
    List<Map<String, Object>> groups = new ArrayList<>();
    for (Group g : GROUPS) {
      long total = db.queryForObject(g.countSql(), args, Long.class);
      groups.add(
          Map.of(
              "key",
              g.key(),
              "label",
              g.label(),
              "total",
              total,
              "rows",
              total == 0 ? List.of() : db.queryForList(g.rowsSql(), args)));
    }
    return Map.of("contractNo", value, "groups", groups, "shown", SHOWN);
  }
}
