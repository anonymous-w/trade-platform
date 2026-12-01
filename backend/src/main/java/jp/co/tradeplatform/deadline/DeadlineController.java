package jp.co.tradeplatform.deadline;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.LocalDate;
import java.util.*;
import jp.co.tradeplatform.common.SearchText;
import jp.co.tradeplatform.config.RecordPermission;
import jp.co.tradeplatform.importdata.ImportPreviewTokens;
import jp.co.tradeplatform.importdata.ContractRevisions;
import jp.co.tradeplatform.notification.NotificationService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.*;
import org.springframework.jdbc.core.namedparam.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class DeadlineController {
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final NotificationService notifications;
  private final ImportPreviewTokens tokens;
  private final RecordPermission recordPermission;

  public DeadlineController(
      NamedParameterJdbcTemplate db,
      ObjectMapper json,
      NotificationService notifications,
      ImportPreviewTokens tokens,
      RecordPermission recordPermission) {
    this.db = db;
    this.json = json;
    this.notifications = notifications;
    this.tokens = tokens;
    this.recordPermission = recordPermission;
  }

  private record Upload(
      String name,
      String hash,
      String contentHash,
      String type,
      byte[] bytes,
      DeadlineParser.Parsed parsed) {}

  /**
   * One record of the file. {@code id} is the saved record with the same five identifying fields
   * ({@code deleted} / {@code manual}: deleted, or registered on screen; neither is updated from
   * Excel) and {@code changes} what the file changes in its source values; without one, {@code
   * similar} lists the saved records of the same contract number (an identifying field may have been
   * corrected in Excel or on screen), which need a decision by a person.
   */
  private record Candidate(
      DeadlineParser.Entry data,
      String key,
      Long id,
      long version,
      boolean conflict,
      List<Map<String, Object>> similar,
      boolean deleted,
      boolean manual,
      List<Map<String, String>> changes) {}

  /** Source fields compared with the saved record (the identifying fields are equal by key). */
  private static final String[][] COMPARED = {
    {"permitDate", "許可日"},
    {"validUntil", "有効期限"},
    {"installationDate", "設置日"},
    {"reportDueDate", "報告提出期限"},
    {"blDate", "貨物B/L日付"},
    {"personInCharge", "担当者"},
    {"responsiblePerson", "責任者"},
    {"conditions", "条件内容"}
  };

  private static final String[][] YEAR_FIELDS = {
    {"dueDate", "期限日"}, {"plannedDate", "予定日"}, {"completedDate", "完了日"}, {"rawText", "記録"}
  };

  private static String plain(JsonNode n) {
    if (n == null || n.isMissingNode() || n.isNull()) return "";
    return n.isValueNode() ? n.asText().strip() : n.toString();
  }

  private static void compare(List<Map<String, String>> out, String label, JsonNode was, JsonNode now) {
    String before = plain(was), after = plain(now);
    if (!before.equals(after)) out.add(Map.of("field", label, "before", before, "after", after));
  }

  /** What the file changes in a saved record's source values (screen corrections are separate). */
  private List<Map<String, String>> changes(DeadlineParser.Entry e, String saved) {
    JsonNode before = json.readTree(saved), after = json.valueToTree(e);
    List<Map<String, String>> out = new ArrayList<>();
    for (String[] f : COMPARED) compare(out, f[1], before.get(f[0]), after.get(f[0]));
    Map<Integer, JsonNode> was = new TreeMap<>(), now = new TreeMap<>();
    for (JsonNode y : before.path("years")) was.put(y.path("year").asInt(), y);
    for (JsonNode y : after.path("years")) now.put(y.path("year").asInt(), y);
    Set<Integer> years = new TreeSet<>(was.keySet());
    years.addAll(now.keySet());
    for (int y : years)
      for (String[] f : YEAR_FIELDS) {
        JsonNode a = was.containsKey(y) ? was.get(y).get(f[0]) : null,
            b = now.containsKey(y) ? now.get(y).get(f[0]) : null;
        // Each line of a year's text starts with its Excel row ("Excel 5行："), which moves when a
        // row is inserted above: compare the text itself.
        if (f[0].equals("rawText")) {
          String was0 = withoutRows(plain(a)), now0 = withoutRows(plain(b));
          if (!was0.equals(now0))
            out.add(Map.of("field", y + "年目 " + f[1], "before", was0, "after", now0));
        } else compare(out, y + "年目 " + f[1], a, b);
      }
    return out;
  }

  private static final java.util.regex.Pattern ROW_PREFIX =
      java.util.regex.Pattern.compile(
          "^\\s*Excel\\s*\\d+(?:\\s*[〜~-]\\s*\\d+)?\\s*行\\s*[：:]\\s*",
          java.util.regex.Pattern.MULTILINE);

  static String withoutRows(String text) {
    return ROW_PREFIX.matcher(text).replaceAll("").strip();
  }

  private Upload upload(MultipartFile file, HttpServletRequest request) throws Exception {
    request.setAttribute("notification.fileName", file.getOriginalFilename());
    String name = NotificationService.fileName(file.getOriginalFilename());
    String type =
        name.toLowerCase(Locale.ROOT).endsWith(".xlsx")
            ? "xlsx"
            : name.toLowerCase(Locale.ROOT).endsWith(".xls") ? "xls" : "";
    if (type.isBlank() || file.getSize() > DeadlineParser.MAX_BYTES)
      throw DeadlineParser.bad("10MB以下の .xlsx / .xls を選択してください");
    byte[] bytes = file.getBytes();
    var parsed = new DeadlineParser().parse(bytes);
    List<ObjectNode> canonical = new ArrayList<>();
    for (var row : parsed.records()) {
      ObjectNode node = json.valueToTree(row);
      node.remove(List.of("cellEvidence", "warnings", "errors"));
      canonical.add(node);
    }
    return new Upload(
        name, hash(bytes), hash(json.writeValueAsBytes(canonical)), type, bytes, parsed);
  }

  private static String hash(byte[] value) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private String key(DeadlineParser.Entry e) throws Exception {
    return hash(
        json.writeValueAsBytes(
            List.of(
                e.contractNo().strip(),
                e.productName().strip(),
                e.modelNo().strip(),
                e.exportPermitNo().strip(),
                e.servicePermitNo().strip())));
  }

  private List<Candidate> candidates(Upload upload) throws Exception {
    List<Candidate> result = new ArrayList<>();
    Map<String, Integer> counts = new HashMap<>();
    for (var e : upload.parsed().records()) counts.merge(key(e), 1, Integer::sum);
    for (var e : upload.parsed().records()) {
      String key = key(e);
      var found =
          db.queryForList(
              "SELECT permit_id,version,deleted_at IS NOT NULL AS deleted,"
                  + "COALESCE(source_data->>'registrationMethod'='MANUAL',false) AS manual,"
                  + "source_data::text AS source FROM t_deadline_permit WHERE import_key=:key",
              Map.of("key", key));
      boolean deleted = !found.isEmpty() && Boolean.TRUE.equals(found.get(0).get("deleted"));
      boolean manual = !found.isEmpty() && Boolean.TRUE.equals(found.get(0).get("manual"));
      List<Map<String, Object>> similar =
          !found.isEmpty() || e.contractNo().isBlank()
              ? List.of()
              : db.queryForList(
                  "SELECT p.permit_id AS \"permitId\",p.version,p.contract_no AS"
                      + " \"contractNo\",p.product_name AS \"productName\",p.model_no AS"
                      + " \"modelNo\",p.export_permit_no AS \"exportPermitNo\",p.service_permit_no"
                      + " AS \"servicePermitNo\",p.overrides<>'{}'::jsonb AS"
                      + " edited,COALESCE(p.source_data->>'registrationMethod'='MANUAL',false) AS"
                      + " manual FROM v_deadline_permit p WHERE p.deleted_at IS NULL AND ("
                      // The same contract also when written differently ("snk-005" / "SNK005").
                      + ContractRevisions.looseSql("p.contract_no")
                      + "=:c OR p.equipment_id IN (SELECT e.equipment_id FROM"
                      + " t_deadline_equipment e JOIN t_deadline_contract k ON"
                      + " k.contract_id=e.contract_id WHERE "
                      + ContractRevisions.looseSql("k.contract_no")
                      + "=:c)) ORDER BY p.permit_id",
                  Map.of("c", ContractRevisions.looseContract(e.contractNo())));
      result.add(
          new Candidate(
              e,
              key,
              found.isEmpty() ? null : ((Number) found.get(0).get("permit_id")).longValue(),
              found.isEmpty() ? 0 : ((Number) found.get(0).get("version")).longValue(),
              counts.get(key) > 1,
              similar,
              deleted,
              manual,
              found.isEmpty() || deleted || manual
                  ? List.of()
                  : changes(e, found.get(0).get("source").toString())));
    }
    return result;
  }

  /** The contract/equipment of an entry: a uniquely matching saved pair, otherwise a new one. */
  private long equipment(DeadlineParser.Entry e) {
    // Reuse a uniquely matching contract/equipment tuple, never the contract number alone.
    var matches =
        db.queryForList(
            "SELECT e.equipment_id FROM t_deadline_equipment e JOIN t_deadline_contract c ON"
                + " c.contract_id=e.contract_id WHERE c.contract_no=:c AND e.product_name=:p"
                + " AND e.model_no=:m",
            Map.of("c", e.contractNo(), "p", e.productName(), "m", e.modelNo()));
    if (matches.size() > 1)
      throw new ResponseStatusException(HttpStatus.CONFLICT, "契約・設備の対応が複数あります。自動結合できません");
    if (matches.size() == 1) return ((Number) matches.get(0).get("equipment_id")).longValue();
    long contract =
        db.queryForObject(
            "INSERT INTO t_deadline_contract(contract_no) VALUES(:no) RETURNING contract_id",
            Map.of("no", e.contractNo()),
            Long.class);
    return db.queryForObject(
        "INSERT INTO t_deadline_equipment(contract_id,product_name,model_no)"
            + " VALUES(:c,:p,:m) RETURNING equipment_id",
        Map.of("c", contract, "p", e.productName(), "m", e.modelNo()),
        Long.class);
  }

  private String token(Upload u, List<Candidate> candidates) {
    return hash(
        (u.hash()
                + candidates.stream()
                    .map(
                        c ->
                            c.key()
                                + ":"
                                + c.id()
                                + ":"
                                + c.version()
                                + c.similar().stream()
                                    .map(m -> "~" + m.get("permitId") + ":" + m.get("version"))
                                    .toList())
                    .toList())
            .getBytes(StandardCharsets.UTF_8));
  }

  @PostMapping(
      value = "/api/imports/deadlines/preview",
      consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @PreAuthorize("@importPermission.allowed(authentication)")
  public Map<String, Object> preview(
      @RequestPart("file") MultipartFile file, Principal user, HttpServletRequest request)
      throws Exception {
    Upload u = upload(file, request);
    var candidates = candidates(u);
    var duplicates =
        db.queryForList(
            "SELECT import_id,file_name,created_at FROM t_deadline_import WHERE file_sha256=:hash"
                + " OR content_sha256=:content",
            Map.of("hash", u.hash(), "content", u.contentHash()));
    List<Map<String, Object>> rows = new ArrayList<>();
    boolean admin = request.isUserInRole("ADMIN");
    int added = 0, existing = 0, errors = 0, similar = 0, changed = 0;
    for (var c : candidates) {
      boolean invalid = c.conflict() || !c.data().errors().isEmpty();
      boolean update = !invalid && c.id() != null && !c.changes().isEmpty();
      if (invalid) errors++;
      else if (c.id() != null) {
        existing++;
        if (update) changed++;
      } else if (!c.similar().isEmpty()) similar++;
      else added++;
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("data", c.data());
      row.put("existingId", c.id());
      row.put("version", c.version());
      row.put("invalid", invalid);
      row.put("conflict", c.conflict());
      row.put("similar", c.similar());
      row.put("existingDeleted", c.deleted());
      row.put("existingManual", c.manual());
      row.put("changes", c.changes());
      row.put(
          "status",
          invalid
              ? "ERROR"
              : update
                  ? "CHANGED"
                  : c.id() != null ? "EXISTING" : c.similar().isEmpty() ? "NEW" : "SIMILAR");
      // A saved record whose source values the file changes is updated by default (administrators);
      // an unchanged one is skipped. Same contract, different identifying fields: no default, a
      // person decides (add or update one).
      row.put(
          "action",
          invalid
              ? "SKIP"
              : update
                  ? (admin ? "UPDATE" : "SKIP")
                  : c.id() != null ? "SKIP" : c.similar().isEmpty() ? "ADD" : null);
      rows.add(row);
    }
    // A preview saves nothing, so it no longer adds a notification (only the saved import does).
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("fileName", u.name());
    result.put("fileHash", u.hash());
    result.put("sheetName", u.parsed().sheetName());
    result.put("headers", u.parsed().headers());
    result.put("headerRow", u.parsed().headerRow());
    result.put("previewToken", token(u, candidates));
    result.put(
        "validationToken",
        tokens.issue("deadline", user.getName(), u.hash() + ":" + u.contentHash()));
    result.put("rows", rows);
    result.put("recordCount", rows.size());
    result.put("rowCount", rows.size());
    result.put(
        "contractCount",
        candidates.stream()
            .map(c -> c.data().contractNo())
            .filter(v -> !v.isBlank())
            .distinct()
            .count());
    result.put(
        "reviewRows", candidates.stream().filter(c -> !c.data().warnings().isEmpty()).count());
    result.put("newCount", added);
    result.put("existingCount", existing);
    result.put("similarCount", similar);
    result.put("changedCount", changed);
    result.put("errorCount", errors);
    result.put("canImport", errors == 0);
    result.put("alreadyImported", !duplicates.isEmpty());
    result.put("duplicates", duplicates);
    return result;
  }

  @PostMapping(value = "/api/imports/deadlines", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @PreAuthorize("@importPermission.allowed(authentication)")
  @Transactional(rollbackFor = Exception.class)
  public Map<String, Object> save(
      @RequestPart("file") MultipartFile file,
      @RequestParam String previewToken,
      @RequestParam String decisions,
      @RequestParam(defaultValue = "") String validationToken,
      @RequestParam(defaultValue = "false") boolean acknowledgeReview,
      Principal user,
      HttpServletRequest request)
      throws Exception {
    if (!acknowledgeReview) throw DeadlineParser.bad("原文・要確認事項と取込方法を確認してください");
    Upload u = upload(file, request);
    tokens.verify(validationToken, "deadline", user.getName(), u.hash() + ":" + u.contentHash());
    // Serializes import decisions; protects the same logical record across concurrent files.
    db.query("SELECT pg_advisory_xact_lock(47182591)", Map.of(), rs -> {});
    Map<String, String> choices;
    try {
      choices = json.readValue(decisions, new TypeReference<Map<String, String>>() {});
    } catch (Exception e) {
      throw DeadlineParser.bad("取込方法を確認してください");
    }
    String submission =
        hash(
            (u.hash() + ":" + previewToken + ":" + json.writeValueAsString(new TreeMap<>(choices)))
                .getBytes(StandardCharsets.UTF_8));
    var prior =
        db.queryForList(
            "SELECT import_id,added_count+updated_count+skipped_count+failed_count AS count FROM"
                + " t_deadline_import WHERE submission_key=:key",
            Map.of("key", submission));
    if (!prior.isEmpty())
      return Map.of(
          "importId",
          prior.get(0).get("import_id"),
          "added",
          0,
          "updated",
          0,
          "skipped",
          prior.get(0).get("count"),
          "failed",
          0,
          "duplicate",
          true);
    var candidates = candidates(u);
    if (!token(u, candidates).equals(previewToken))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "ファイルまたは登録済みデータが変わりました。再度プレビューしてください");

    if (candidates.stream().anyMatch(c -> c.conflict() || !c.data().errors().isEmpty()))
      throw DeadlineParser.bad("契約番号等にエラーがあります。全件を修正して再度プレビューしてください。今回は保存していません");
    if (!request.isUserInRole("ADMIN")
        && choices.values().stream().anyMatch(v -> v != null && v.startsWith("UPDATE")))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "既存記録の更新には管理者権限が必要です");
    long undecided =
        candidates.stream()
            .filter(c -> !c.similar().isEmpty() && !c.conflict() && c.data().errors().isEmpty())
            .filter(c -> choices.get(String.valueOf(c.data().sourceRow())) == null)
            .count();
    if (undecided > 0)
      throw DeadlineParser.bad(
          "同じ契約番号（表記の違いを含む）の既存記録と内容が異なる行 "
              + undecided
              + " 件の取込方法（追加・既存記録の更新・スキップ）を選択してください");
    if (choices.size() != candidates.size()) throw DeadlineParser.bad("全件の取込方法を選択してください");
    if (choices.values().stream().allMatch("SKIP"::equals)) {
      var saved =
          db.queryForList(
              "SELECT import_id FROM t_deadline_import WHERE file_sha256=:file OR"
                  + " content_sha256=:content ORDER BY import_id DESC LIMIT 1",
              Map.of("file", u.hash(), "content", u.contentHash()));
      if (!saved.isEmpty())
        return Map.of(
            "importId",
            saved.getFirst().get("import_id"),
            "batchId",
            saved.getFirst().get("import_id"),
            "added",
            0,
            "updated",
            0,
            "skipped",
            candidates.size(),
            "failed",
            0,
            "duplicate",
            true,
            "rowCount",
            0,
            "contractCount",
            0,
            "reviewRows",
            0);
    }
    int added = 0, updated = 0, skipped = 0, failed = 0;
    List<MapSqlParameterSource> logs = new ArrayList<>();
    Set<Long> targets = new HashSet<>();
    for (var c : candidates) {
      var e = c.data();
      String action = choices.get(String.valueOf(e.sourceRow()));
      if (action == null
          || !(Set.of("ADD", "UPDATE", "SKIP").contains(action)
              || action.matches("UPDATE:[1-9][0-9]{0,17}")))
        throw DeadlineParser.bad("取込方法が不正です");
      Long id = c.id();
      // "UPDATE:<id>": this row is a corrected version of the chosen saved record of the contract.
      Map<String, Object> chosen = null;
      if (action.startsWith("UPDATE:")) {
        long target = Long.parseLong(action.substring(7));
        chosen =
            c.similar().stream()
                .filter(m -> ((Number) m.get("permitId")).longValue() == target)
                .findFirst()
                .orElseThrow(() -> DeadlineParser.bad("更新する既存記録を確認してください"));
        id = target;
        action = "UPDATE";
      }
      String source = json.writeValueAsString(e);
      if (c.conflict() || !e.errors().isEmpty()) {
        if (!action.equals("SKIP")) throw DeadlineParser.bad("エラー行は登録できません");
        action = "ERROR";
        failed++;
      } else if (action.equals("SKIP")) skipped++;
      else {
        if (action.equals("ADD") && c.id() != null)
          throw new ResponseStatusException(HttpStatus.CONFLICT, "既存記録は追加できません。更新またはスキップを選択してください");
        if (action.equals("UPDATE") && id == null) throw DeadlineParser.bad("新規記録は更新できません");
        if (action.equals("UPDATE") && !targets.add(id))
          throw DeadlineParser.bad("同じ既存記録を複数の行で更新することはできません");
        // Values corrected on screen stay in force (stored separately, they win over the source); only
        // deleted records and records registered by hand are not updated from Excel.
        if (action.equals("UPDATE")
            && Boolean.TRUE.equals(
                db.queryForObject(
                    "SELECT deleted_at IS NOT NULL OR"
                        + " COALESCE(source_data->>'registrationMethod'='MANUAL',false) FROM"
                        + " t_deadline_permit WHERE permit_id=:id FOR UPDATE",
                    Map.of("id", id),
                    Boolean.class)))
          throw new ResponseStatusException(
              HttpStatus.CONFLICT, "削除済み、または画面で登録された記録はExcelから更新できません。詳細を確認してください");
        MapSqlParameterSource p =
            new MapSqlParameterSource("key", c.key())
                .addValue("export", e.exportPermitNo())
                .addValue("service", e.servicePermitNo())
                .addValue("permitDate", e.permitDate())
                .addValue("expiry", e.validUntil())
                .addValue("installation", e.installationDate())
                .addValue("report", e.reportDueDate())
                .addValue("bl", e.blDate())
                .addValue("person", e.personInCharge())
                .addValue("responsible", e.responsiblePerson())
                .addValue("conditions", e.conditions())
                .addValue("data", source)
                .addValue("user", user.getName());
        if (id == null) {
          p.addValue("equipment", equipment(e));
          id =
              db.queryForObject(
                  """
                  INSERT INTO t_deadline_permit(equipment_id,import_key,export_permit_no,service_permit_no,permit_date,valid_until,installation_date,report_due_date,bl_date,person_in_charge,responsible_person,conditions_text,source_data,created_by,updated_by)
                  VALUES(:equipment,:key,:export,:service,:permitDate,:expiry,:installation,:report,:bl,:person,:responsible,:conditions,CAST(:data AS jsonb),:user,:user) RETURNING permit_id
                  """,
                  p,
                  Long.class);
          added++;
        } else if (chosen != null) {
          // The identifying fields change too: new permit numbers, and the contract/equipment of the
          // corrected product name or model.
          p.addValue("id", id)
              .addValue("version", ((Number) chosen.get("version")).longValue())
              .addValue("equipment", equipment(e));
          int n =
              db.update(
                  """
                  UPDATE t_deadline_permit SET equipment_id=:equipment,import_key=:key,export_permit_no=:export,service_permit_no=:service,
                  permit_date=:permitDate,valid_until=:expiry,installation_date=:installation,report_due_date=:report,bl_date=:bl,
                  person_in_charge=:person,responsible_person=:responsible,conditions_text=:conditions,source_data=CAST(:data AS jsonb),version=version+1,updated_by=:user,updated_at=CURRENT_TIMESTAMP
                  WHERE permit_id=:id AND version=:version
                  """,
                  p);
          if (n != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変更されました。再プレビューしてください");
          updated++;
        } else {
          p.addValue("id", id).addValue("version", c.version());
          int n =
              db.update(
                  """
                  UPDATE t_deadline_permit SET permit_date=:permitDate,valid_until=:expiry,installation_date=:installation,report_due_date=:report,bl_date=:bl,
                  person_in_charge=:person,responsible_person=:responsible,conditions_text=:conditions,source_data=CAST(:data AS jsonb),version=version+1,updated_by=:user,updated_at=CURRENT_TIMESTAMP
                  WHERE permit_id=:id AND version=:version
                  """,
                  p);
          if (n != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変更されました。再プレビューしてください");
          updated++;
        }
        for (var year : e.years())
          db.update(
              """
              INSERT INTO t_deadline_year(permit_id,year_no,source_due_date,source_planned_date,source_completed_date,source_text)
              VALUES(:id,:year,:due,:planned,:completed,:raw) ON CONFLICT(permit_id,year_no) DO UPDATE SET
              source_due_date=EXCLUDED.source_due_date,source_planned_date=EXCLUDED.source_planned_date,source_completed_date=EXCLUDED.source_completed_date,source_text=EXCLUDED.source_text
              """,
              new MapSqlParameterSource("id", id)
                  .addValue("year", year.year())
                  .addValue("due", year.dueDate())
                  .addValue("planned", year.plannedDate())
                  .addValue("completed", year.completedDate())
                  .addValue("raw", year.rawText()));
      }
      logs.add(
          new MapSqlParameterSource("row", e.sourceRow())
              .addValue("id", id)
              .addValue("action", action)
              .addValue("data", source));
    }
    long batch =
        db.queryForObject(
            """
            INSERT INTO t_deadline_import(file_name,file_sha256,submission_key,file_content,file_type,sheet_name,parser_version,added_count,updated_count,skipped_count,failed_count,created_by,content_sha256,row_count,contract_count,review_rows,header_data)
            VALUES(:name,:hash,:submission,:content,:type,:sheet,'deadline-v2',:added,:updated,:skipped,:failed,:user,:semantic,:rows,:contracts,:reviews,CAST(:headers AS jsonb)) RETURNING import_id
            """,
            new MapSqlParameterSource("name", u.name())
                .addValue("hash", u.hash())
                .addValue("submission", submission)
                .addValue("content", u.bytes())
                .addValue("type", u.type())
                .addValue("sheet", u.parsed().sheetName())
                .addValue("added", added)
                .addValue("updated", updated)
                .addValue("skipped", skipped)
                .addValue("failed", failed)
                .addValue("user", user.getName())
                .addValue("semantic", u.contentHash())
                .addValue("rows", candidates.size())
                .addValue(
                    "contracts",
                    candidates.stream().map(c -> c.data().contractNo()).distinct().count())
                .addValue(
                    "reviews",
                    candidates.stream().filter(c -> !c.data().warnings().isEmpty()).count())
                .addValue("headers", json.writeValueAsString(u.parsed().headers())),
            Long.class);
    for (var log : logs) {
      log.addValue("batch", batch);
      db.update(
          "INSERT INTO t_deadline_import_row(import_id,source_row,permit_id,action,source_data)"
              + " VALUES(:batch,:row,:id,:action,CAST(:data AS jsonb))",
          log);
    }
    notifications.record(
        user.getName(),
        "deadline-import:" + batch,
        NotificationService.Type.DATA_IMPORT,
        u.name() + "：追加 " + added + "、更新 " + updated + "、スキップ " + skipped + "、エラー " + failed
            + " 件。");
    Map<String, Object> result =
        new LinkedHashMap<>(
            Map.of(
                "importId",
                batch,
                "added",
                added,
                "updated",
                updated,
                "skipped",
                skipped,
                "failed",
                failed,
                "duplicate",
                false));
    result.put("batchId", batch);
    result.put("rowCount", added + updated);
    result.put(
        "contractCount",
        candidates.stream()
            .filter(c -> !"SKIP".equals(choices.get(String.valueOf(c.data().sourceRow()))))
            .map(c -> c.data().contractNo())
            .distinct()
            .count());
    result.put(
        "reviewRows",
        candidates.stream()
            .filter(
                c ->
                    !"SKIP".equals(choices.get(String.valueOf(c.data().sourceRow())))
                        && !c.data().warnings().isEmpty())
            .count());
    return result;
  }

  @GetMapping("/api/imports/deadlines/history")
  public Map<String, Object> history(@RequestParam(defaultValue = "0") int page) {
    if (page < 0) throw DeadlineParser.bad("ページが不正です");
    return Map.of(
        "rows",
        db.queryForList(
            "SELECT"
                + " import_id,file_name,sheet_name,row_count,contract_count,review_rows,added_count,updated_count,skipped_count,failed_count,created_by,created_at"
                + " FROM t_deadline_import ORDER BY import_id DESC LIMIT 20 OFFSET :offset",
            Map.of("offset", (long) page * 20)),
        "total",
        db.queryForObject("SELECT count(*) FROM t_deadline_import", Map.of(), Long.class));
  }

  @GetMapping("/api/imports/deadlines/{id}/rows")
  public List<Map<String, Object>> importRows(@PathVariable long id) {
    return db.queryForList(
        "SELECT source_row,permit_id,action,source_data::text FROM t_deadline_import_row WHERE"
            + " import_id=:id ORDER BY source_row",
        Map.of("id", id));
  }

  @GetMapping("/api/imports/deadlines/{id}/file")
  public ResponseEntity<byte[]> original(@PathVariable long id) {
    var rows =
        db.queryForList(
            "SELECT file_name,file_content,file_type FROM t_deadline_import WHERE import_id=:id",
            Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "元ファイルがありません");
    var row = rows.get(0);
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "private, no-store")
        .header(
            "Content-Disposition",
            ContentDisposition.attachment()
                .filename((String) row.get("file_name"), StandardCharsets.UTF_8)
                .build()
                .toString())
        .body((byte[]) row.get("file_content"));
  }

  private static final String FROM =
      " FROM v_deadline_permit p JOIN t_deadline_equipment e ON e.equipment_id=p.equipment_id JOIN"
          + " t_deadline_contract c ON c.contract_id=e.contract_id LEFT JOIN LATERAL (SELECT"
          + " b.import_id AS source_batch_id,b.file_name AS source_file_name,b.sheet_name AS"
          + " source_sheet_name,r.source_row FROM t_deadline_import_row r JOIN t_deadline_import b"
          + " ON b.import_id=r.import_id WHERE r.permit_id=p.permit_id AND r.action IN"
          + " ('ADD','UPDATE') ORDER BY b.import_id DESC LIMIT 1) src ON TRUE";

  @GetMapping("/api/deadlines")
  public Map<String, Object> list(
      @RequestParam(defaultValue = "") String contract,
      @RequestParam(defaultValue = "") String product,
      @RequestParam(defaultValue = "") String model,
      @RequestParam(defaultValue = "") String permit,
      @RequestParam(defaultValue = "") String person,
      @RequestParam(required = false) Long batch,
      @RequestParam(defaultValue = "permitDate") String dateType,
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @RequestParam(required = false)
          LocalDate dateFrom,
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) @RequestParam(required = false)
          LocalDate dateTo,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      @RequestParam(defaultValue = "") String status,
      @RequestParam(defaultValue = "deadline") String sort,
      @RequestParam(defaultValue = "asc") String order) {
    if ((batch != null && batch <= 0)
        || page < 0
        || size < 1
        || size > 100
        || List.of(contract, product, model, permit, person).stream()
            .anyMatch(s -> s.length() > 200)) throw DeadlineParser.bad("検索条件を確認してください");
    if (!status.isEmpty()
        && !Set.of("OVERDUE", "SOON", "SCHEDULED", "DONE", "NONE").contains(status))
      throw DeadlineParser.bad("状態の指定が不正です");
    // Whitelisted sort expressions only; "deadline" = most urgent status first, then the nearest
    // open deadline.
    String sortSql =
        switch (sort) {
          case "deadline" ->
              "CASE deadline_status WHEN 'OVERDUE' THEN 0 WHEN 'SOON' THEN 1 WHEN 'SCHEDULED' THEN"
                  + " 2 WHEN 'DONE' THEN 3 ELSE 4 END %1$s,next_due_date %1$s NULLS LAST";
          case "nextDue" -> "next_due_date %1$s NULLS LAST";
          case "contract" -> "contract_no %1$s NULLS LAST";
          case "permitDate" -> "permit_date %1$s NULLS LAST";
          case "validUntil" -> "valid_until %1$s NULLS LAST";
          default -> throw DeadlineParser.bad("並び順の指定が不正です");
        };
    if (!Set.of("asc", "desc").contains(order)) throw DeadlineParser.bad("並び順の指定が不正です");
    LocalDate today = DeadlineStatus.today();
    if (dateFrom != null && dateTo != null && dateFrom.isAfter(dateTo))
      throw DeadlineParser.bad("開始日は終了日以前にしてください");
    String dateColumn =
        switch (dateType) {
          case "permitDate" -> "p.permit_date";
          case "validUntil" -> "p.valid_until";
          case "blDate" -> "p.bl_date";
          default -> throw DeadlineParser.bad("日付種類が不正です");
        };
    StringBuilder where = new StringBuilder(" WHERE p.deleted_at IS NULL");
    Map<String, Object> args = new HashMap<>(Map.of("limit", size, "offset", (long) page * size));
    filter(where, args, "p.contract_no", "contract", contract);
    filter(where, args, "p.product_name", "product", product);
    filter(where, args, "p.model_no", "model", model);
    filter(where, args, "p.export_permit_no", "permit", permit);
    filter(where, args, "p.person_in_charge", "person", person);
    if (dateFrom != null) {
      where.append(" AND " + dateColumn + ">=:from");
      args.put("from", dateFrom);
    }
    if (dateTo != null) {
      where.append(" AND " + dateColumn + "<=:to");
      args.put("to", dateTo);
    }
    if (batch != null) {
      where.append(
          // The records this import added or updated (not the saved ones it skipped).
          " AND EXISTS(SELECT 1 FROM t_deadline_import_row ir WHERE ir.permit_id=p.permit_id AND"
              + " ir.import_id=:batch AND ir.action IN ('ADD','UPDATE'))");
      args.put("batch", batch);
    }
    args.put("today", today);
    args.put("soon", today.plusDays(DeadlineStatus.SOON_DAYS));
    String base =
        """
        SELECT p.permit_id,c.contract_id,e.equipment_id,p.contract_no,p.product_name,p.model_no,
          p.export_permit_no,p.permit_date,p.valid_until,p.person_in_charge,p.responsible_person,p.conditions_text,src.source_batch_id,src.source_file_name,src.source_sheet_name,src.source_row,
          NULL::text AS export_no,NULL::text AS manufacturer,
          dl.next_due_date,dl.next_due_year,(dl.next_due_date-CAST(:today AS date)) AS days_left,
        """
            + DeadlineStatus.STATUS_SQL
            + """
               AS deadline_status,
              (SELECT jsonb_agg(jsonb_build_object('year',y.year_no,'due',y.source_due_date,
                'planned',y.source_planned_date,'completed',y.source_completed_date,'text',y.source_text,
                'manualPlanned',y.manual_planned_date,'manualCompleted',y.manual_completed_date,'manualStatus',y.manual_status)
                ORDER BY y.year_no)::text FROM v_deadline_year y WHERE y.permit_id=p.permit_id) AS years_json
            """
            + FROM
            + DeadlineStatus.LATERAL_SQL
            + where;
    String outer = status.isEmpty() ? "" : " WHERE deadline_status=:status";
    if (!status.isEmpty()) args.put("status", status);
    long total =
        db.queryForObject("SELECT count(*) FROM (" + base + ") listed" + outer, args, Long.class);
    String orderBy =
        " ORDER BY " + String.format(sortSql, order.toUpperCase(Locale.ROOT)) + ",permit_id DESC";
    return Map.of(
        "rows",
        db.queryForList(
            "SELECT * FROM ("
                + base
                + ") listed"
                + outer
                + orderBy
                + " LIMIT :limit OFFSET :offset",
            args),
        "total",
        total,
        "page",
        page,
        "size",
        size,
        "today",
        today);
  }

  /**
   * Open yearly records that are overdue or due within the reminder window, nearest first (home
   * page).
   */
  @GetMapping("/api/deadlines/upcoming")
  public Map<String, Object> upcoming(@RequestParam(defaultValue = "6") int limit) {
    if (limit < 1 || limit > 50) throw DeadlineParser.bad("件数を確認してください");
    LocalDate today = DeadlineStatus.today();
    Map<String, Object> args =
        Map.of("today", today, "soon", today.plusDays(DeadlineStatus.SOON_DAYS), "limit", limit);
    String open =
        " FROM v_deadline_year y JOIN v_deadline_permit p ON p.permit_id=y.permit_id WHERE"
            + " p.deleted_at IS NULL AND y.source_due_date IS NOT NULL AND"
            + " (COALESCE(y.manual_completed_date,y.source_completed_date) IS NULL OR"
            + " COALESCE(y.manual_completed_date,y.source_completed_date)>CAST(:today AS date)) AND"
            + " y.source_due_date<=CAST(:soon AS date)";
    var counts =
        db.queryForMap(
            "SELECT count(*) FILTER (WHERE y.source_due_date<CAST(:today AS date)) AS"
                + " overdue,count(*) FILTER (WHERE y.source_due_date>=CAST(:today AS date)) AS soon"
                + open,
            args);
    var rows =
        db.queryForList(
            "SELECT"
                + " p.permit_id,p.contract_no,p.product_name,p.export_permit_no,y.year_no,y.source_due_date"
                + " AS due_date,(y.source_due_date-CAST(:today AS date)) AS days_left,CASE WHEN"
                + " y.source_due_date<CAST(:today AS date) THEN 'OVERDUE' ELSE 'SOON' END AS"
                + " deadline_status"
                + open
                + " ORDER BY y.source_due_date,p.permit_id,y.year_no LIMIT :limit",
            args);
    return Map.of(
        "today",
        today,
        "windowDays",
        DeadlineStatus.SOON_DAYS,
        "overdue",
        counts.get("overdue"),
        "soon",
        counts.get("soon"),
        "rows",
        rows);
  }

  private static void filter(
      StringBuilder w, Map<String, Object> a, String col, String key, String value) {
    if (!value.isBlank()) {
      w.append(" AND " + col + " ILIKE :" + key);
      a.put(key, SearchText.contains(value.strip()));
    }
  }

  @GetMapping("/api/deadlines/{id}")
  public Map<String, Object> detail(@PathVariable long id, Authentication auth) throws Exception {
    var rows =
        db.queryForList(
            "SELECT"
                + " p.*,c.contract_id,src.source_batch_id,src.source_file_name,src.source_sheet_name,src.source_row"
                + FROM
                + " WHERE p.permit_id=:id",
            Map.of("id", id));
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    var data = rows.get(0);
    if (data.get("deleted_at") != null
        && auth.getAuthorities().stream().noneMatch(a -> a.getAuthority().equals("ROLE_ADMIN")))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "記録が見つかりません");
    data.put("source_data", json.readTree(data.get("source_data").toString()));
    data.remove("import_key");
    return Map.of(
        "today",
        DeadlineStatus.today(),
        "soonDays",
        DeadlineStatus.SOON_DAYS,
        "record",
        data,
        "canEdit",
        recordPermission.canEdit(auth, "deadline", id),
        "years",
        db.queryForList(
            "SELECT"
                + " year_no,source_due_date,source_planned_date,source_completed_date,source_text,manual_planned_date,manual_completed_date,manual_status,manual_notes,due_edited,planned_edited,completed_edited"
                + " FROM v_deadline_year WHERE permit_id=:id ORDER BY year_no",
            Map.of("id", id)),
        "attachments",
        db.queryForList(
            "SELECT DISTINCT b.import_id,b.file_name,b.created_at FROM t_deadline_import b JOIN"
                + " t_deadline_import_row r ON r.import_id=b.import_id WHERE r.permit_id=:id ORDER"
                + " BY b.import_id DESC",
            Map.of("id", id)));
  }
}
