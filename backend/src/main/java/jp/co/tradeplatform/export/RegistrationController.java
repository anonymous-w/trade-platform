package jp.co.tradeplatform.export;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.*;
import jp.co.tradeplatform.config.RecordPermission;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/export-registrations")
public class RegistrationController {
  private final NamedParameterJdbcTemplate db;
  private final RecordPermission recordPermission;
  private final ObjectMapper json;
  private final NotificationService notifications;

  public RegistrationController(
      NamedParameterJdbcTemplate db,
      NotificationService notifications,
      RecordPermission recordPermission,
      ObjectMapper json) {
    this.db = db;
    this.notifications = notifications;
    this.recordPermission = recordPermission;
    this.json = json;
  }

  public record Input(
      String contractNo,
      String equipmentName,
      String modelNo,
      String manufacturer,
      String partName,
      String quantity,
      String widthMm,
      String depthMm,
      String heightMm,
      String weightKg,
      String volumeM3,
      String containerText,
      String departurePort,
      String destinationPort,
      Long version) {}

  static ResponseStatusException bad(String message) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }

  static String text(String value, String label, int max, boolean required) {
    String result = value == null ? "" : value.strip();
    if (required && result.isEmpty()) throw bad(label + "を入力してください");
    if (result.length() > max || result.chars().anyMatch(Character::isISOControl))
      throw bad(label + "は" + max + "文字以内で、制御文字を含めず入力してください");
    return result.isEmpty() ? null : result;
  }

  static BigDecimal number(String value, String label, boolean required) {
    if (value == null || value.isBlank()) {
      if (required) throw bad(label + "を入力してください");
      return null;
    }
    String raw = value.strip();
    if (!raw.matches("[0-9]{1,12}(\\.[0-9]{1,6})?"))
      throw bad(label + "は整数12桁・小数6桁以内の数値で入力してください（指数・単位・カンマ不可）");
    BigDecimal n = new BigDecimal(raw);
    if (n.signum() <= 0) throw bad(label + "は0より大きい数値で入力してください");
    return n;
  }

  static MapSqlParameterSource values(Input r) {
    if (r == null) throw bad("入力内容を確認してください");
    return new MapSqlParameterSource("contract", text(r.contractNo(), "契約番号", 50, true))
        .addValue("equipment", text(r.equipmentName(), "設備名称", 300, true))
        .addValue("model", text(r.modelNo(), "型番", 100, false))
        .addValue("manufacturer", text(r.manufacturer(), "メーカー", 200, false))
        .addValue("part", text(r.partName(), "分解部名称", 200, false))
        .addValue("quantity", number(r.quantity(), "数量", true))
        .addValue("width", number(r.widthMm(), "幅 W", false))
        .addValue("depth", number(r.depthMm(), "奥行 D", false))
        .addValue("height", number(r.heightMm(), "高さ H", false))
        .addValue("weight", number(r.weightKg(), "重量", false))
        .addValue("volume", number(r.volumeM3(), "体積", false))
        .addValue("container", text(r.containerText(), "コンテナ", 200, false))
        .addValue("departure", text(r.departurePort(), "出発港", 200, false))
        .addValue("destination", text(r.destinationPort(), "目的港", 200, false));
  }

  // Numbers are strings on the wire, retaining original decimal precision when editing.
  private static final String SELECT =
      """
      SELECT registration_id AS id, contract_no AS "contractNo", equipment_name AS "equipmentName",
        model_no AS "modelNo", manufacturer, part_name AS "partName", quantity::text AS quantity,
        width_mm::text AS "widthMm", depth_mm::text AS "depthMm", height_mm::text AS "heightMm",
        weight_kg::text AS "weightKg", volume_m3::text AS "volumeM3", container_text AS "containerText",
        departure_port AS "departurePort", destination_port AS "destinationPort", version,
        created_by AS "createdBy", updated_by AS "updatedBy", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM t_export_registration
      """;

  @GetMapping("/{id}")
  public Map<String, Object> detail(@PathVariable long id, Authentication auth) {
    var rows =
        db.queryForList(
            SELECT + " WHERE registration_id=:id AND deleted_at IS NULL", Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "登録データが見つかりません");
    var result = rows.getFirst();
    result.put("canEdit", recordPermission.canEdit(auth, "registration", id));
    return result;
  }

  private void checkDuplicate(MapSqlParameterSource p, Long id) {
    // Serialize registration saves; stabilize the existing sources during the check.
    db.query("SELECT pg_advisory_xact_lock(47182592)", Map.of(), rs -> {});
    db.getJdbcTemplate()
        .execute("LOCK TABLE t_packing_source_row, t_deadline_contract IN SHARE MODE");
    p.addValue("id", id == null ? -1L : id);
    // A contract can have several manually entered items, also next to an imported packing list
    // (an item missing from it). A duplicate is the same item: contract, equipment, model and part.
    // Deleted manual entries count (they can be restored); deleted or replaced imported rows do not.
    boolean found =
        Boolean.TRUE.equals(
            db.queryForObject(
                """
                SELECT EXISTS (
                  SELECT 1 FROM t_export_registration WHERE registration_id<>:id AND contract_no=:contract
                    AND equipment_name=:equipment AND COALESCE(model_no,'')=COALESCE(:model,'')
                    AND COALESCE(part_name,'')=COALESCE(:part,'')
                  UNION ALL SELECT 1 FROM v_packing_source_row WHERE deleted_at IS NULL AND superseded_at IS NULL
                    AND btrim(contract_no)=:contract AND btrim(equipment_name)=:equipment
                    AND btrim(model_no)=COALESCE(:model,'') AND btrim(part_name)=COALESCE(:part,'')
                )
                """,
                p,
                Boolean.class));
    if (found)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "同じ契約・設備名称・型番・分解部名称の記録があります。輸出管理一覧で既存記録を確認してください。削除済みの手入力記録は削除済みデータから復元できます。重複登録はできません");
  }

  @PostMapping
  @PreAuthorize("@importPermission.allowed(authentication)")
  @Transactional
  public Map<String, Object> create(@RequestBody Input input, Authentication actor) {
    var p = values(input);
    checkDuplicate(p, null);
    p.addValue("user", actor.getName());
    long id =
        db.queryForObject(
            """
            INSERT INTO t_export_registration(contract_no,equipment_name,model_no,manufacturer,part_name,quantity,
              width_mm,depth_mm,height_mm,weight_kg,volume_m3,container_text,departure_port,destination_port,created_by,updated_by)
            VALUES(:contract,:equipment,:model,:manufacturer,:part,:quantity,:width,:depth,:height,:weight,:volume,:container,:departure,:destination,:user,:user)
            RETURNING registration_id
            """,
            p,
            Long.class);
    notifications.record(
        actor.getName(),
        "registration:" + id + ":1",
        NotificationService.Type.DATA_UPDATE,
        "契約 " + p.getValue("contract") + " の手入力データを登録しました（未確定）。");
    return detail(id, actor);
  }

  @PutMapping("/{id}")
  @PreAuthorize("@recordPermission.canEdit(authentication, 'registration', #id)")
  @Transactional
  public Map<String, Object> update(
      @PathVariable long id, @RequestBody Input input, Authentication actor)
      throws JacksonException {
    var p = values(input);
    if (input.version() == null || input.version() < 1) throw bad("更新対象のバージョンがありません。詳細から再度開いてください");
    var before = detail(id, actor);
    checkDuplicate(p, id);
    p.addValue("user", actor.getName()).addValue("version", input.version());
    int changed =
        db.update(
            """
            UPDATE t_export_registration SET contract_no=:contract,equipment_name=:equipment,model_no=:model,
              manufacturer=:manufacturer,part_name=:part,quantity=:quantity,width_mm=:width,depth_mm=:depth,height_mm=:height,
              weight_kg=:weight,volume_m3=:volume,container_text=:container,departure_port=:departure,destination_port=:destination,
              version=version+1,updated_by=:user,updated_at=CURRENT_TIMESTAMP WHERE registration_id=:id AND version=:version AND deleted_at IS NULL
            """,
            p);
    if (changed != 1)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "他の操作で更新されています。入力内容を控え、詳細を再読込みしてから更新してください");
    notifications.record(
        actor.getName(),
        "registration:" + id + ":" + (input.version() + 1),
        NotificationService.Type.DATA_UPDATE,
        "契約 " + p.getValue("contract") + " の手入力データを更新しました（未確定）。");
    var after = detail(id, actor);
    db.update(
        "INSERT INTO"
            + " t_business_record_audit(record_kind,record_id,registration_id,action,record_version,before_values,after_values,changed_by)"
            + " VALUES('registration',:id,:id,'UPDATE',:version,CAST(:before AS jsonb),CAST(:after"
            + " AS jsonb),:actor)",
        new MapSqlParameterSource("id", id)
            .addValue("version", input.version() + 1)
            .addValue("before", json.writeValueAsString(before))
            .addValue("after", json.writeValueAsString(after))
            .addValue("actor", actor.getName()));
    return after;
  }
}
