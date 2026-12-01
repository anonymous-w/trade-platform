package jp.co.tradeplatform.export;

import tools.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.*;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.deadline.DeadlineStatus;
import jp.co.tradeplatform.importdata.PackingSourceView;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Per-record corrections and recoverable deletion. Never rewrites source JSON/files. */
@RestController
@RequestMapping("/api/business-records")
@PreAuthorize("hasRole('ADMIN')")
public class BusinessRecordController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final NotificationService notifications;

  public BusinessRecordController(
      NamedParameterJdbcTemplate db, ObjectMapper json, NotificationService notifications) {
    this.db = db;
    this.json = json;
    this.notifications = notifications;
  }

  public record Field(
      String key,
      String label,
      boolean numeric,
      boolean required,
      boolean allowZero,
      int maxLength,
      boolean date) {}

  /** restoreReplaced: restore a record entered by hand although an import replaced it. */
  public record Change(
      Long version, Map<String, String> fields, Boolean calculateTotal, Boolean restoreReplaced) {
    public Change(Long version, Map<String, String> fields) {
      this(version, fields, null, null);
    }
  }

  public record Selected(String kind, Long id, Long version) {}

  /** confirmed: the review reasons of an imported row were checked (false: not yet). */
  public record Review(Boolean confirmed) {}

  public record Purge(List<Selected> records, String confirmation) {}

  private record Target(String table, String view, String id, String auditColumn) {}

  private static Target target(String kind) {
    return switch (kind) {
      case "source" ->
          new Target(
              "t_packing_source_row", "v_packing_source_row", "source_id", "packing_source_id");
      case "invoice-source" ->
          new Target(
              "t_invoice_source_row", "v_invoice_source_row", "source_id", "invoice_source_id");
      case "deadline" ->
          new Target("t_deadline_permit", "v_deadline_permit", "permit_id", "deadline_permit_id");
      case "registration" ->
          new Target(
              "t_export_registration",
              "t_export_registration",
              "registration_id",
              "registration_id");
      default -> throw new ResponseStatusException(HttpStatus.NOT_FOUND, "対象の記録がありません");
    };
  }

  private static Field text(String k, String l, boolean required) {
    return new Field(k, l, false, required, false, k.equals("contractNo") ? 200 : 4000, false);
  }

  private static Field number(String k, String l, boolean required, boolean zero) {
    return new Field(k, l, true, required, zero, 64, false);
  }

  static List<Field> schema(String kind) {
    if (kind.equals("deadline")) {
      List<Field> fields =
          new ArrayList<>(
              List.of(
                  text("contractNo", "契約番号", true),
                  text("productName", "商品名", true),
                  text("modelNo", "型番", false),
                  text("exportPermitNo", "輸出許可番号", false),
                  text("servicePermitNo", "役務許可番号", false)));
      String[] keys = {"permitDate", "validUntil", "installationDate", "reportDueDate", "blDate"},
          labels = {"許可日", "有効期限", "設置日", "報告提出期限", "貨物B/L日付"};
      for (int i = 0; i < keys.length; i++)
        fields.add(new Field(keys[i], labels[i], false, false, false, 10, true));
      // Per year: the original text plus the dates the reminders use (completion date stops the
      // reminders).
      for (int i = 1; i <= 5; i++)
        fields.addAll(
            List.of(
                text("year" + i + "Text", i + "年目の記録", false),
                new Field("year" + i + "Due", i + "年目 期限日", false, false, false, 10, true),
                new Field("year" + i + "Planned", i + "年目 予定日", false, false, false, 10, true),
                new Field("year" + i + "Completed", i + "年目 完了日", false, false, false, 10, true)));
      fields.addAll(
          List.of(
              text("personInCharge", "担当者", false),
              text("responsiblePerson", "責任者", false),
              text("conditions", "条件内容", false)));
      return fields;
    }
    List<Field> fields = new ArrayList<>(List.of(text("contractNo", "契約番号", true)));
    if (kind.equals("invoice-source"))
      fields.addAll(
          List.of(
              text("goods", "商品名", true),
              text("modelNo", "型番", false),
              text("maker", "メーカー", false),
              text("manufacturingDate", "製造年月", false),
              new Field("currencyCode", "通貨", false, true, false, 3, false),
              number("quantity", "数量", true, false),
              text("quantityUnit", "数量単位", false),
              number("unitPrice", "単価", false, true),
              number("total", "明細金額", false, true),
              number("contractTotal", "契約総額", false, true),
              text("contractParty", "契約先", false)));
    else
      fields.addAll(
          List.of(
              text("equipmentName", "設備名称", true),
              text("modelNo", "型番", false),
              text("partName", "分解部名称", false),
              text("partCode", "包装番号", false),
              number("quantity", "数量", true, false),
              text("quantityUnit", "数量単位", false),
              number("widthMm", "幅 W（mm）", false, false),
              number("depthMm", "奥行 D（mm）", false, false),
              number("heightMm", "高さ H（mm）", false, false),
              number("weightKg", "重量（kg）", false, true),
              number("volumeM3", "体積（m³）", false, true),
              text("containerText", "コンテナ", false),
              text("departurePort", "出発港", false),
              text("destinationPort", "目的港", false),
              number("freightAmount", "運送費", false, true)));
    return fields;
  }

  static String validated(Field field, String value) {
    String s = value == null ? "" : value.strip();
    if (s.isEmpty()) {
      if (field.required()) throw bad(field.label() + "を入力してください");
      return null;
    }
    if (s.length() > field.maxLength()
        || s.chars()
            .anyMatch(c -> c == 0 || c == 127 || c < 32 && c != '\n' && c != '\r' && c != '\t'))
      throw bad(field.label() + "の文字数・内容を確認してください");
    if (field.key().equals("contractNo") && s.chars().anyMatch(Character::isISOControl))
      throw bad("契約番号は1行で入力してください");
    if (field.date()) {
      try {
        if (!s.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new IllegalArgumentException();
        LocalDate.parse(s);
      } catch (Exception e) {
        throw bad(field.label() + "は有効な年月日で入力してください");
      }
      return s;
    }
    if (field.key().equals("currencyCode") && !s.matches("[A-Z]{3}"))
      throw bad("通貨はJPYなど3文字の英大文字で入力してください");
    if (field.numeric()) {
      if (!s.matches("[0-9]{1,24}(\\.[0-9]{1,30})?"))
        throw bad(field.label() + "は単位・カンマを含めず数値で入力してください");
      BigDecimal n = new BigDecimal(s);
      if (n.precision() > 40 || n.signum() < 0 || !field.allowZero() && n.signum() == 0)
        throw bad(field.label() + "の数値を確認してください");
      return n.toPlainString();
    }
    return field.key().matches("year[1-5]Text") ? value : s;
  }

  /**
   * A completion date stops the reminders, so it must already have happened (plans go in the
   * planned date).
   */
  static void checkYearDates(Map<String, String> values, LocalDate today) {
    for (int i = 1; i <= 5; i++) {
      String completed = values.get("year" + i + "Completed");
      if (completed != null && LocalDate.parse(completed).isAfter(today))
        throw bad(i + "年目の完了日に未来の日付は入力できません（予定は予定日に入力してください）");
    }
  }

  private static ResponseStatusException bad(String s) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, s);
  }

  private static ResponseStatusException conflict() {
    return new ResponseStatusException(HttpStatus.CONFLICT, "他の操作で変更されています。詳細を再読込みしてください");
  }

  private Map<String, Object> row(String kind, long id, boolean lock) {
    if (id < 1) throw bad("対象の記録を確認してください");
    Target t = target(kind);
    var rows =
        db.queryForList(
            "SELECT * FROM "
                + (lock ? t.table() : t.view())
                + " WHERE "
                + t.id()
                + "=:id"
                + (lock ? " FOR UPDATE" : ""),
            Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "対象の記録がありません");
    return rows.getFirst();
  }

  private Map<String, String> values(String kind, long id) throws Exception {
    return values(kind, id, false);
  }

  private Map<String, String> values(String kind, long id, boolean original) throws Exception {
    var r = row(kind, id, false);
    Map<String, String> out = new LinkedHashMap<>();
    if (kind.equals("registration")) {
      String[] camel = {
        "contractNo",
        "equipmentName",
        "modelNo",
        "manufacturer",
        "partName",
        "quantity",
        "widthMm",
        "depthMm",
        "heightMm",
        "weightKg",
        "volumeM3",
        "containerText",
        "departurePort",
        "destinationPort"
      };
      String[] snake = {
        "contract_no",
        "equipment_name",
        "model_no",
        "manufacturer",
        "part_name",
        "quantity",
        "width_mm",
        "depth_mm",
        "height_mm",
        "weight_kg",
        "volume_m3",
        "container_text",
        "departure_port",
        "destination_port"
      };
      for (int i = 0; i < camel.length; i++) {
        Object v = r.get(snake[i]);
        out.put(
            camel[i],
            v instanceof BigDecimal n ? n.toPlainString() : v == null ? null : v.toString());
      }
    } else {
      var data =
          PackingSourceView.read(
              json,
              r.get(kind.equals("deadline") ? "source_data" : original ? "original_data" : "data")
                  .toString());
      if (kind.equals("deadline")) {
        if (data.get("years") instanceof List<?> years)
          for (Object entry : years)
            if (entry instanceof Map<?, ?> year) {
              String n = String.valueOf(year.get("year"));
              data.put("year" + n + "Text", year.get("rawText"));
              data.put("year" + n + "Due", year.get("dueDate"));
              data.put("year" + n + "Planned", year.get("plannedDate"));
              data.put("year" + n + "Completed", year.get("completedDate"));
            }
        if (!original) data.putAll(PackingSourceView.read(json, r.get("overrides").toString()));
      }
      for (var field : schema(kind)) {
        Object v = data.get(field.key());
        out.put(field.key(), v == null ? null : v.toString());
      }
    }
    return out;
  }

  @GetMapping("/{kind}/{id}")
  @PreAuthorize("@recordPermission.canEdit(authentication, #kind, #id)")
  public Map<String, Object> editable(@PathVariable String kind, @PathVariable long id)
      throws Exception {
    var r = row(kind, id, false);
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("kind", kind);
    out.put("id", id);
    out.put("version", r.get("version"));
    out.put("deleted", r.get("deleted_at") != null);
    out.put("supersededByBatch", r.get("superseded_by_batch"));
    out.put("replacedByImport", replacedByImport(kind, id));
    out.put("fields", values(kind, id));
    out.put("schema", kind.equals("registration") ? List.of() : schema(kind));
    if (kind.equals("deadline")) {
      var files =
          db.queryForList(
              "SELECT b.file_name,b.import_id,r.source_row FROM t_deadline_import_row r JOIN"
                  + " t_deadline_import b ON b.import_id=r.import_id WHERE r.permit_id=:id AND"
                  + " r.action IN ('ADD','UPDATE') ORDER BY b.import_id DESC LIMIT 1",
              Map.of("id", id));
      if (!files.isEmpty()) {
        out.put("sourceRow", files.getFirst().get("source_row"));
        out.put("batchId", files.getFirst().get("import_id"));
        out.put("fileName", files.getFirst().get("file_name"));
      }
    } else if (!kind.equals("registration")) {
      if (kind.equals("invoice-source")) out.put("currency", r.get("currency_code"));
      out.put("sourceRow", r.get("source_row"));
      out.put("batchId", r.get("batch_id"));
      if (r.get("batch_id") != null)
        out.put(
            "fileName",
            db.queryForObject(
                "SELECT file_name FROM "
                    + (kind.equals("source") ? "t_packing_import_batch" : "t_invoice_import_batch")
                    + " WHERE batch_id=:b",
                Map.of("b", r.get("batch_id")),
                String.class));
    }
    return out;
  }

  /** The import that replaced (and deleted) this record entered by hand, if any. */
  private Long replacedByImport(String kind, long id) {
    if (!kind.equals("registration") && !kind.equals("invoice-source")) return null;
    Target t = target(kind);
    var found =
        db.queryForList(
            "SELECT deleted_by_import FROM " + t.table() + " WHERE " + t.id() + "=:id",
            Map.of("id", id),
            Long.class);
    return found.isEmpty() ? null : found.getFirst();
  }

  /** A row replaced by a later import is part of the archive only; edit the current rows instead. */
  private static void refuseReplaced(Map<String, Object> row) {
    if (row.get("superseded_by_batch") != null)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "この明細は取込管理番号 " + row.get("superseded_by_batch") + " の新しい資料に置き換えられています。現在の明細を編集してください");
  }

  private void checkVersion(Map<String, Object> row, Change input) {
    if (input == null || input.version() == null || input.version() < 1)
      throw bad("更新対象のバージョンを確認してください");
    if (((Number) row.get("version")).longValue() != input.version()) throw conflict();
  }

  private void audit(
      String kind,
      long id,
      String action,
      long version,
      Map<String, String> before,
      Map<String, String> after,
      String actor)
      throws Exception {
    Target t = target(kind);
    db.update(
        "INSERT INTO t_business_record_audit(record_kind,record_id,"
            + t.auditColumn()
            + ",action,record_version,before_values,after_values,changed_by)"
            + " VALUES(:kind,:id,:id,:action,:version,CAST(:before AS jsonb),CAST(:after AS"
            + " jsonb),:actor)",
        new MapSqlParameterSource("kind", kind)
            .addValue("id", id)
            .addValue("action", action)
            .addValue("version", version)
            .addValue("before", json.writeValueAsString(before))
            .addValue("after", json.writeValueAsString(after))
            .addValue("actor", actor));
    notifications.record(
        actor,
        "record:" + kind + ":" + id + ":" + version,
        action.equals("DELETE")
            ? NotificationService.Type.DATA_DELETE
            : NotificationService.Type.DATA_UPDATE,
        "契約 "
            + Objects.toString(after.get("contractNo"), "—")
            + " の明細を"
            + switch (action) {
              case "DELETE" -> "削除しました（復元可能）。";
              case "RESTORE" -> "復元しました。";
              default -> "更新しました。";
            });
  }

  @PutMapping("/{kind}/{id}")
  @PreAuthorize("@recordPermission.canEdit(authentication, #kind, #id)")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> update(
      @PathVariable String kind, @PathVariable long id, @RequestBody Change input, Principal actor)
      throws Exception {
    if (kind.equals("registration")) throw bad("手入力の更新は既存の登録画面で実行してください");
    Target t = target(kind);
    var locked = row(kind, id, true);
    checkVersion(locked, input);
    if (locked.get("deleted_at") != null) throw conflict();
    refuseReplaced(locked);
    if (input.fields() == null || input.fields().isEmpty()) throw bad("変更する項目がありません");
    var before = values(kind, id);
    Map<String, String> patch = new LinkedHashMap<>();
    boolean automatic = Boolean.TRUE.equals(input.calculateTotal());
    if (automatic && !kind.equals("invoice-source")) throw bad("明細金額の自動計算はインボイスで使用してください");
    for (var entry : input.fields().entrySet()) {
      Field field =
          schema(kind).stream()
              .filter(f -> f.key().equals(entry.getKey()))
              .findFirst()
              .orElseThrow(() -> bad("変更できない項目が含まれています"));
      if (!automatic || !field.key().equals("total"))
        patch.put(field.key(), validated(field, entry.getValue()));
    }
    if (automatic) {
      var proposed = new HashMap<>(before);
      proposed.putAll(patch);
      String quantity =
          validated(
              schema(kind).stream()
                  .filter(f -> f.key().equals("quantity"))
                  .findFirst()
                  .orElseThrow(),
              proposed.get("quantity"));
      String price =
          validated(
              schema(kind).stream()
                  .filter(f -> f.key().equals("unitPrice"))
                  .findFirst()
                  .orElseThrow(),
              proposed.get("unitPrice"));
      patch.put("total", ManualRegistrationController.calculatedTotal(quantity, price));
    }
    if (kind.equals("deadline")
        && (patch.containsKey("permitDate") || patch.containsKey("validUntil"))) {
      var proposed = new HashMap<>(before);
      proposed.putAll(patch);
      if (proposed.get("permitDate") != null
          && proposed.get("validUntil") != null
          && proposed.get("validUntil").compareTo(proposed.get("permitDate")) < 0)
        throw bad("有効期限は許可日以降で入力してください");
    }
    if (kind.equals("deadline")) {
      var proposed = new HashMap<>(before);
      proposed.putAll(patch);
      checkYearDates(proposed, DeadlineStatus.today());
    }
    var originals = values(kind, id, true);
    List<String> clear = new ArrayList<>();
    for (var key : new ArrayList<>(patch.keySet()))
      if (Objects.equals(patch.get(key), originals.get(key))) {
        clear.add(key);
        patch.remove(key);
      }
    int n =
        db.update(
            "UPDATE "
                + t.table()
                + " SET overrides=(overrides||CAST(:patch AS jsonb))-ARRAY(SELECT"
                + " jsonb_array_elements_text(CAST(:clear AS"
                + " jsonb))),version=version+1,updated_by=:actor,updated_at=CURRENT_TIMESTAMP WHERE"
                + " "
                + t.id()
                + "=:id AND version=:version AND deleted_at IS NULL",
            new MapSqlParameterSource("id", id)
                .addValue("version", input.version())
                .addValue("patch", json.writeValueAsString(patch))
                .addValue("clear", json.writeValueAsString(clear))
                .addValue("actor", actor.getName()));
    if (n != 1) throw conflict();
    var after = values(kind, id);
    audit(kind, id, "UPDATE", input.version() + 1, before, after, actor.getName());
    return editable(kind, id);
  }

  private Map<String, Object> deletion(
      String kind, long id, Change input, Principal actor, boolean restore) throws Exception {
    Target t = target(kind);
    var locked = row(kind, id, true);
    checkVersion(locked, input);
    boolean deleted = locked.get("deleted_at") != null;
    if (deleted == !restore) throw conflict();
    refuseReplaced(locked);
    if (restore
        && (kind.equals("source") || kind.equals("invoice-source"))
        && locked.get("batch_id") != null
        && Boolean.TRUE.equals(
            db.queryForObject(
                "SELECT cancelled_at IS NOT NULL FROM "
                    + (kind.equals("source") ? "t_packing_import_batch" : "t_invoice_import_batch")
                    + " WHERE batch_id=:b",
                Map.of("b", locked.get("batch_id")),
                Boolean.class)))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "取り消された取込み（取込管理番号 " + locked.get("batch_id") + "）の明細は復元できません。必要ならExcelを取り込み直してください");
    // A record entered by hand that an import replaced: the imported rows hold the same goods, so
    // restoring it counts them twice (amounts too). Only on explicit confirmation.
    if (restore
        && locked.get("deleted_by_import") != null
        && !Boolean.TRUE.equals(input.restoreReplaced()))
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "この手入力の記録は取込み（取込管理番号 "
              + locked.get("deleted_by_import")
              + "）で置き換えられています。復元すると取込んだ明細と重複して計上されます。復元の確認画面で重複を確認してから復元してください");
    var before = values(kind, id);
    int n =
        db.update(
            "UPDATE "
                + t.table()
                + " SET deleted_at="
                + (restore ? "NULL" : "CURRENT_TIMESTAMP")
                + ",deleted_by="
                + (restore ? "NULL" : ":actor")
                // A record entered by hand that an import replaced: restored on its own now.
                + (restore && (kind.equals("registration") || kind.equals("invoice-source"))
                    ? ",deleted_by_import=NULL"
                    : "")
                + ",version=version+1,updated_by=:actor,updated_at=CURRENT_TIMESTAMP WHERE "
                + t.id()
                + "=:id AND version=:version",
            new MapSqlParameterSource("id", id)
                .addValue("version", input.version())
                .addValue("actor", actor.getName()));
    if (n != 1) throw conflict();
    audit(
        kind,
        id,
        restore ? "RESTORE" : "DELETE",
        input.version() + 1,
        before,
        before,
        actor.getName());
    return editable(kind, id);
  }

  @DeleteMapping("/{kind}/{id}")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> delete(
      @PathVariable String kind, @PathVariable long id, @RequestBody Change input, Principal actor)
      throws Exception {
    return deletion(kind, id, input, actor, false);
  }

  @PostMapping("/{kind}/{id}/restore")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> restore(
      @PathVariable String kind, @PathVariable long id, @RequestBody Change input, Principal actor)
      throws Exception {
    return deletion(kind, id, input, actor, true);
  }

  /**
   * Marks the review reasons of an imported row as checked (or not). The row's values stay as they
   * are; its version advances like any change, and the change history records who marked it.
   */
  @PostMapping("/{kind}/{id}/review")
  @PreAuthorize("@recordPermission.canEdit(authentication, #kind, #id)")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> review(
      @PathVariable String kind, @PathVariable long id, @RequestBody Review input, Principal actor)
      throws Exception {
    if (!kind.equals("source") && !kind.equals("invoice-source"))
      throw bad("要確認の確認は取り込んだ明細で使用してください");
    if (input == null || input.confirmed() == null) throw bad("確認内容を指定してください");
    Target t = target(kind);
    var locked = row(kind, id, true);
    if (!Boolean.TRUE.equals(locked.get("needs_review"))) throw bad("この明細には要確認事項がありません");
    boolean was = locked.get("review_confirmed_at") != null, now = input.confirmed();
    if (was != now) {
      db.update(
          "UPDATE "
              + t.table()
              + " SET review_confirmed_at="
              + (now ? "CURRENT_TIMESTAMP" : "NULL")
              + ",review_confirmed_by="
              + (now ? ":actor" : "NULL")
              + ",version=version+1 WHERE "
              + t.id()
              + "=:id",
          new MapSqlParameterSource("id", id).addValue("actor", actor.getName()));
      var fields = values(kind, id);
      Map<String, Object> before = new LinkedHashMap<>(fields), after = new LinkedHashMap<>(fields);
      before.put("reviewConfirmed", was);
      after.put("reviewConfirmed", now);
      db.update(
          "INSERT INTO t_business_record_audit(record_kind,record_id,"
              + t.auditColumn()
              + ",action,record_version,before_values,after_values,changed_by)"
              + " VALUES(:kind,:id,:id,'REVIEW',:version,CAST(:before AS jsonb),CAST(:after AS"
              + " jsonb),:actor)",
          new MapSqlParameterSource("kind", kind)
              .addValue("id", id)
              .addValue("version", ((Number) locked.get("version")).longValue() + 1)
              .addValue("before", json.writeValueAsString(before))
              .addValue("after", json.writeValueAsString(after))
              .addValue("actor", actor.getName()));
    }
    var state =
        db.queryForMap(
            "SELECT review_confirmed_at,review_confirmed_by FROM "
                + t.table()
                + " WHERE "
                + t.id()
                + "=:id",
            Map.of("id", id));
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("confirmed", now);
    out.put("reviewConfirmedAt", state.get("review_confirmed_at"));
    out.put("reviewConfirmedBy", state.get("review_confirmed_by"));
    return out;
  }

  @GetMapping("/{kind}/{id}/history")
  @PreAuthorize("@recordPermission.canEdit(authentication, #kind, #id)")
  public List<Map<String, Object>> history(@PathVariable String kind, @PathVariable long id) {
    target(kind);
    var args = Map.of("kind", kind, "id", id);
    if (!Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM t_business_record_audit WHERE record_kind=:kind AND"
                + " record_id=:id AND action='PURGE')",
            args,
            Boolean.class))) row(kind, id, false);
    return db.queryForList(
        "SELECT audit_id,action,record_version,changed_by,changed_at FROM t_business_record_audit"
            + " WHERE record_kind=:kind AND record_id=:id ORDER BY audit_id DESC",
        args);
  }

  @PostMapping("/purge")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> purge(@RequestBody Purge input, Principal actor) throws Exception {
    if (input == null
        || !"完全削除".equals(input.confirmation())
        || input.records() == null
        || input.records().isEmpty()
        || input.records().size() > 20) throw bad("完全削除する明細を1〜20件選択し、確認してください");
    Set<String> seen = new HashSet<>();
    List<Selected> selected = new ArrayList<>(input.records());
    for (var item : selected) {
      if (item == null
          || item.kind() == null
          || item.id() == null
          || item.id() < 1
          || item.version() == null
          || item.version() < 1) throw bad("選択した明細を確認してください");
      target(item.kind());
      if (!seen.add(item.kind() + ":" + item.id())) throw bad("同じ明細が重複しています");
    }
    selected.sort(Comparator.comparing(Selected::kind).thenComparing(Selected::id));
    // Lock and validate the whole selection before removing anything; a stale item rolls back all.
    for (var item : selected) {
      var locked = row(item.kind(), item.id(), true);
      checkVersion(locked, new Change(item.version(), null));
      if (locked.get("deleted_at") == null)
        throw new ResponseStatusException(HttpStatus.CONFLICT, "削除済みの明細だけを完全削除できます。再検索してください");
    }
    for (var item : selected) {
      Target t = target(item.kind());
      var snapshot = editable(item.kind(), item.id());
      snapshot.remove("schema");
      snapshot.put("deletedBy", row(item.kind(), item.id(), false).get("deleted_by"));
      if (item.kind().equals("deadline"))
        snapshot.put(
            "annualRecords",
            db.queryForList(
                "SELECT"
                    + " year_no,source_due_date::text,source_planned_date::text,source_completed_date::text,source_text,manual_planned_date::text,manual_completed_date::text,manual_status,manual_notes"
                    + " FROM t_deadline_year WHERE permit_id=:id ORDER BY year_no",
                Map.of("id", item.id())));
      var args =
          new MapSqlParameterSource("kind", item.kind())
              .addValue("id", item.id())
              .addValue("version", item.version() + 1)
              .addValue("snapshot", json.writeValueAsString(snapshot))
              .addValue("actor", actor.getName());
      // Detach historical references explicitly, preserving every original before/after snapshot.
      db.update(
          "UPDATE t_business_record_audit SET"
              + " packing_source_id=NULL,invoice_source_id=NULL,registration_id=NULL,deadline_permit_id=NULL,purged_at=CURRENT_TIMESTAMP"
              + " WHERE record_kind=:kind AND record_id=:id",
          args);
      db.update(
          "INSERT INTO"
              + " t_business_record_audit(record_kind,record_id,action,record_version,before_values,after_values,changed_by,purged_at)"
              + " VALUES(:kind,:id,'PURGE',:version,CAST(:snapshot AS"
              + " jsonb),'{}'::jsonb,:actor,CURRENT_TIMESTAMP)",
          args);
      if (item.kind().equals("deadline")) {
        // Import history keeps its original row/file and the former permit ID via the retained
        // audit.
        db.update(
            "UPDATE t_deadline_import_row SET purged_permit_id=permit_id,permit_id=NULL WHERE"
                + " permit_id=:id",
            args);
        db.update("DELETE FROM t_deadline_year WHERE permit_id=:id", args);
      }
      int removed =
          db.update(
              "DELETE FROM "
                  + t.table()
                  + " WHERE "
                  + t.id()
                  + "=:id AND deleted_at IS NOT NULL AND version=:expected",
              args.addValue("expected", item.version()));
      if (removed != 1) throw conflict();
      notifications.record(
          actor.getName(),
          "record:" + item.kind() + ":" + item.id() + ":purge",
          NotificationService.Type.DATA_DELETE,
          "契約 "
              + Objects.toString(((Map<?, ?>) snapshot.get("fields")).get("contractNo"), "—")
              + " の明細を完全削除しました。原Excelと操作履歴は保持しています。");
    }
    return Map.of("deletedCount", selected.size());
  }

  @GetMapping("/purge-history")
  public Map<String, Object> purgeHistory(
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "all") String type) {
    if (keyword.length() > 200
        || page < 0
        || !Set.of("all", "exports", "source", "invoice-source", "registration", "deadline")
            .contains(type)) throw bad("検索条件を確認してください");
    String from =
        " FROM t_business_record_audit WHERE action='PURGE' AND"
            + " (before_values->'fields'->>'contractNo' ILIKE :q OR"
            + " COALESCE(before_values->'fields'->>'equipmentName',before_values->'fields'->>'goods',before_values->'fields'->>'productName')"
            + " ILIKE :q)";
    if (type.equals("exports"))
      from += " AND record_kind IN ('source','invoice-source','registration')";
    else if (!type.equals("all")) from += " AND record_kind=:kind";
    var args =
        new MapSqlParameterSource("q", SearchText.contains(keyword.strip()))
            .addValue("kind", type)
            .addValue("offset", (long) page * 20);
    return Map.of(
        "rows",
        db.queryForList(
            "SELECT audit_id,record_kind AS kind,record_id,before_values->'fields'->>'contractNo'"
                + " AS contract_no,COALESCE(before_values->'fields'->>'equipmentName',before_values->'fields'->>'goods',before_values->'fields'->>'productName')"
                + " AS equipment_name,before_values->>'fileName' AS"
                + " file_name,before_values->>'sourceRow' AS source_row,changed_by,changed_at"
                + from
                + " ORDER BY changed_at DESC,audit_id DESC LIMIT 20 OFFSET :offset",
            args),
        "total",
        db.queryForObject("SELECT count(*)" + from, args, Long.class));
  }

  @GetMapping("/deleted")
  public Map<String, Object> deleted(
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "all") String type) {
    if (keyword.length() > 200
        || page < 0
        || !Set.of("all", "exports", "source", "invoice-source", "registration", "deadline")
            .contains(type)) throw bad("検索条件を確認してください");
    String records =
        "(SELECT 'source' AS kind,source_id AS"
            + " id,contract_no,equipment_name,version,deleted_at,deleted_by,NULL::bigint AS"
            + " replaced_by_import FROM v_packing_source_row WHERE superseded_at IS NULL AND batch_id"
            + " NOT IN (SELECT batch_id FROM t_packing_import_batch WHERE cancelled_at IS NOT NULL)"
            + " UNION ALL SELECT"
            + " 'invoice-source',v.source_id,v.contract_no,v.goods,v.version,v.deleted_at,v.deleted_by,"
            + "t.deleted_by_import FROM v_invoice_source_row v JOIN t_invoice_source_row t ON"
            + " t.source_id=v.source_id WHERE v.superseded_at IS NULL AND (v.batch_id IS NULL OR"
            + " v.batch_id NOT IN (SELECT batch_id FROM t_invoice_import_batch WHERE cancelled_at IS"
            + " NOT NULL)) UNION ALL SELECT"
            + " 'registration',registration_id,contract_no,equipment_name,version,deleted_at,deleted_by,"
            + "deleted_by_import FROM t_export_registration UNION ALL SELECT"
            + " 'deadline',p.permit_id,p.contract_no,p.product_name,p.version,p.deleted_at,p.deleted_by,"
            + "NULL FROM v_deadline_permit p) r WHERE deleted_at IS NOT NULL AND (contract_no ILIKE :q"
            + " OR equipment_name ILIKE :q)";
    if (type.equals("exports"))
      records += " AND kind IN ('source','invoice-source','registration')";
    else if (!type.equals("all")) records += " AND kind=:kind";
    var args =
        new MapSqlParameterSource("q", SearchText.contains(keyword.strip()))
            .addValue("offset", (long) page * 20)
            .addValue("kind", type);
    return Map.of(
        "rows",
        db.queryForList(
            "SELECT * FROM "
                + records
                + " ORDER BY deleted_at DESC,kind,id LIMIT 20 OFFSET :offset",
            args),
        "total",
        db.queryForObject("SELECT count(*) FROM " + records, args, Long.class));
  }
}
