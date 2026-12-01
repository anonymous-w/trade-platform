package jp.co.tradeplatform.export;

import tools.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.security.*;
import java.time.LocalDate;
import java.util.*;
import jp.co.tradeplatform.deadline.DeadlineStatus;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Typed manual entries, with no invented Excel file/batch/row or formal export fields. */
@RestController
@RequestMapping("/api/manual-registrations")
@PreAuthorize("@importPermission.allowed(authentication)")
public class ManualRegistrationController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final NotificationService notifications;

  public ManualRegistrationController(
      NamedParameterJdbcTemplate db, ObjectMapper json, NotificationService notifications) {
    this.db = db;
    this.json = json;
    this.notifications = notifications;
  }

  public record Input(Map<String, String> fields, Boolean calculateTotal) {}

  private static ResponseStatusException bad(String value) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, value);
  }

  private static ResponseStatusException duplicate() {
    return new ResponseStatusException(HttpStatus.CONFLICT, "同じ契約・商品・型番の記録があります。既存の明細を確認してください");
  }

  private Map<String, String> validate(String kind, Input input) {
    if (input == null || input.fields() == null) throw bad("入力内容を確認してください");
    var schema = BusinessRecordController.schema(kind);
    var allowed = schema.stream().map(BusinessRecordController.Field::key).toList();
    if (input.fields().keySet().stream().anyMatch(key -> !allowed.contains(key)))
      throw bad("登録できない項目が含まれています");
    boolean automatic = Boolean.TRUE.equals(input.calculateTotal());
    if (automatic && !kind.equals("invoice-source")) throw bad("明細金額の自動計算はインボイスで使用してください");
    Map<String, String> values = new LinkedHashMap<>();
    for (var field : schema)
      values.put(
          field.key(),
          BusinessRecordController.validated(
              field,
              automatic && field.key().equals("total") ? null : input.fields().get(field.key())));
    if (automatic)
      values.put("total", calculatedTotal(values.get("quantity"), values.get("unitPrice")));
    if (kind.equals("deadline")
        && values.get("permitDate") != null
        && values.get("validUntil") != null
        && values.get("validUntil").compareTo(values.get("permitDate")) < 0)
      throw bad("有効期限は許可日以降で入力してください");
    if (kind.equals("deadline"))
      BusinessRecordController.checkYearDates(values, DeadlineStatus.today());
    return values;
  }

  static String calculatedTotal(String quantity, String price) {
    if (quantity == null || price == null) throw bad("自動計算には数量と単価を入力してください");
    String result =
        new BigDecimal(quantity)
            .multiply(new BigDecimal(price))
            .stripTrailingZeros()
            .toPlainString();
    return BusinessRecordController.validated(
        BusinessRecordController.schema("invoice-source").stream()
            .filter(f -> f.key().equals("total"))
            .findFirst()
            .orElseThrow(),
        result);
  }

  private static BigDecimal number(Map<String, String> v, String key) {
    return v.get(key) == null ? null : new BigDecimal(v.get(key));
  }

  private static LocalDate date(Map<String, String> v, String key) {
    return v.get(key) == null ? null : LocalDate.parse(v.get(key));
  }

  @PostMapping("/{type}")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> create(
      @PathVariable String type, @RequestBody Input input, Principal actor) throws Exception {
    String kind =
        switch (type) {
          case "invoice" -> "invoice-source";
          case "monitor" -> "deadline";
          default -> throw bad("登録するデータの種類を確認してください");
        };
    var v = validate(kind, input);
    db.query(
        "SELECT pg_advisory_xact_lock(:lock)",
        Map.of("lock", kind.equals("deadline") ? 47182591L : 47182594L),
        rs -> {});
    long id =
        kind.equals("invoice-source") ? invoice(v, actor.getName()) : monitor(v, actor.getName());
    notifications.record(
        actor.getName(),
        "manual:" + kind + ":" + id,
        NotificationService.Type.DATA_UPDATE,
        (type.equals("invoice") ? "インボイス" : "5年間監視") + "を登録しました。");
    return Map.of("id", id, "kind", kind, "version", 1);
  }

  private long invoice(Map<String, String> v, String actor) throws Exception {
    var p = new MapSqlParameterSource(v);
    // The same line: a current one, or a deleted line entered by hand (restorable). Deleted imported
    // lines (also those of a cancelled import) do not count, like packing registrations.
    var same =
        db.queryForMap(
            "SELECT COALESCE(bool_or(deleted_at IS NULL),false) AS live,count(*) AS n FROM"
                + " v_invoice_source_row WHERE superseded_at IS NULL AND (deleted_at IS NULL OR"
                + " batch_id IS NULL) AND contract_no=:contractNo AND goods=:goods AND"
                + " COALESCE(model_no,'')=COALESCE(:modelNo,'') AND"
                + " COALESCE(manufacturing_date,'')=COALESCE(:manufacturingDate,'')",
            p);
    if (Boolean.TRUE.equals(same.get("live"))) throw duplicate();
    if (((Number) same.get("n")).longValue() > 0)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "同じ契約・商品・型番・製造年月の手入力の明細が削除済みです。削除済みデータから復元してください（不要なら完全削除してから登録できます）");
    var data = new LinkedHashMap<String, Object>(v);
    data.put("registrationMethod", "MANUAL");
    data.put("warnings", List.of());
    data.put("errors", List.of());
    data.put("rawCells", Map.of());
    p.addValue("actor", actor).addValue("data", json.writeValueAsString(data));
    for (String key : List.of("quantity", "unitPrice", "total", "contractTotal"))
      p.addValue(key, number(v, key));
    return db.queryForObject(
        """
        INSERT INTO t_invoice_source_row(contract_no,goods,model_no,maker,manufacturing_date,quantity,quantity_unit,unit_price,line_amount,contract_total,contract_party,currency_code,needs_review,data,registration_by,registered_at)
        VALUES(:contractNo,:goods,:modelNo,:maker,:manufacturingDate,:quantity,:quantityUnit,:unitPrice,:total,:contractTotal,:contractParty,:currencyCode,false,CAST(:data AS jsonb),:actor,CURRENT_TIMESTAMP) RETURNING source_id
        """,
        p,
        Long.class);
  }

  private long monitor(Map<String, String> v, String actor) throws Exception {
    String key =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest(
                        json.writeValueAsBytes(
                            List.of(
                                v.get("contractNo"),
                                v.get("productName"),
                                Objects.toString(v.get("modelNo"), ""),
                                Objects.toString(v.get("exportPermitNo"), ""),
                                Objects.toString(v.get("servicePermitNo"), "")))));
    var p = new MapSqlParameterSource(v).addValue("key", key);
    if (Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM t_deadline_permit WHERE import_key=:key)",
            p,
            Boolean.class))) throw duplicate();
    var matches =
        db.queryForList(
            "SELECT e.equipment_id FROM t_deadline_equipment e JOIN t_deadline_contract c ON"
                + " c.contract_id=e.contract_id WHERE c.contract_no=:contractNo AND"
                + " e.product_name=:productName AND COALESCE(e.model_no,'')=COALESCE(:modelNo,'')",
            p);
    if (matches.size() > 1)
      throw new ResponseStatusException(HttpStatus.CONFLICT, "契約・商品に対応する記録が複数あります。既存記録を確認してください");
    long equipment;
    if (matches.isEmpty()) {
      long contract =
          db.queryForObject(
              "INSERT INTO t_deadline_contract(contract_no) VALUES(:contractNo) RETURNING"
                  + " contract_id",
              p,
              Long.class);
      equipment =
          db.queryForObject(
              "INSERT INTO t_deadline_equipment(contract_id,product_name,model_no)"
                  + " VALUES(:id,:productName,:modelNo) RETURNING equipment_id",
              p.addValue("id", contract),
              Long.class);
    } else equipment = ((Number) matches.getFirst().get("equipment_id")).longValue();
    var data = new LinkedHashMap<String, Object>(v);
    data.put("registrationMethod", "MANUAL");
    data.put("warnings", List.of());
    data.put("errors", List.of());
    data.put("rawCells", Map.of());
    List<Map<String, Object>> years = new ArrayList<>();
    // The registered dates are this record's source dates (the reminders use the due and completion
    // dates).
    for (int year = 1; year <= 5; year++) {
      var row = new LinkedHashMap<String, Object>();
      row.put("year", year);
      row.put("rawText", v.get("year" + year + "Text"));
      row.put("dueDate", v.get("year" + year + "Due"));
      row.put("plannedDate", v.get("year" + year + "Planned"));
      row.put("completedDate", v.get("year" + year + "Completed"));
      years.add(row);
    }
    data.put("years", years);
    p.addValue("equipment", equipment)
        .addValue("actor", actor)
        .addValue("data", json.writeValueAsString(data));
    for (String field :
        List.of("permitDate", "validUntil", "installationDate", "reportDueDate", "blDate"))
      p.addValue(field, date(v, field));
    long id =
        db.queryForObject(
            """
            INSERT INTO t_deadline_permit(equipment_id,import_key,export_permit_no,service_permit_no,permit_date,valid_until,installation_date,report_due_date,bl_date,person_in_charge,responsible_person,conditions_text,source_data,created_by,updated_by)
            VALUES(:equipment,:key,:exportPermitNo,:servicePermitNo,:permitDate,:validUntil,:installationDate,:reportDueDate,:blDate,:personInCharge,:responsiblePerson,:conditions,CAST(:data AS jsonb),:actor,:actor) RETURNING permit_id
            """,
            p,
            Long.class);
    for (int year = 1; year <= 5; year++)
      db.update(
          "INSERT INTO"
              + " t_deadline_year(permit_id,year_no,source_text,source_due_date,source_planned_date,source_completed_date)"
              + " VALUES(:id,:year,:text,:due,:planned,:completed)",
          new MapSqlParameterSource("id", id)
              .addValue("year", year)
              .addValue("text", v.get("year" + year + "Text"))
              .addValue("due", date(v, "year" + year + "Due"))
              .addValue("planned", date(v, "year" + year + "Planned"))
              .addValue("completed", date(v, "year" + year + "Completed")));
    return id;
  }
}
