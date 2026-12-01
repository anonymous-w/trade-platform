package jp.co.tradeplatform.importdata;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.function.Function;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.ObjectReader;

/**
 * Compares a packing or invoice workbook with the rows already saved, one contract number at a
 * time. Workbook rows have no stable identifier (row numbers move), so the contract is the unit:
 * its saved rows from every current import are compared with the file's rows as a set, ignoring
 * order, position and formatting. Original imported values are compared, never on-screen edits.
 *
 * <p>Per contract the person importing chooses: add the rows that are not saved yet (another
 * shipment of the contract, also when a cumulative workbook lists the earlier rows again), replace
 * the saved rows (a corrected version; the old rows stay in the archive, hidden from searches and
 * totals) or skip. A contract identical to what is saved is always skipped, so a cumulative workbook
 * can be imported again without duplicating unchanged contracts. A contract missing from the file is
 * left as it is.
 *
 * <p>Saved rows belong to the contract number shown on screen: a row whose contract number was
 * corrected on screen is compared under the corrected number when the file has it, otherwise under
 * the number it was imported with. Records entered by hand (packing registrations, invoice lines)
 * are never compared; a new contract that has some needs a decision, since the workbook usually
 * replaces them.
 */
@Component
public class ContractRevisions {
  public enum Status {
    /** No saved rows for the contract. */
    NEW,
    /** The saved rows (original values) equal the file's rows. */
    SAME,
    /** The saved rows differ from the file. */
    CHANGED,
    /** The saved rows differ and some were edited or deleted on screen. */
    EDITED,
    /** No imported rows, but records of the contract were entered by hand. */
    MANUAL
  }

  public enum Action {
    ADD,
    REPLACE,
    SKIP
  }

  /**
   * The tables of one workbook kind; recordKind / auditColumn as in t_business_record_audit, and
   * the same for the records entered by hand (manualTable, its id column, kind and audit column).
   */
  public record Source(
      String kind,
      String rows,
      String view,
      String batches,
      String recordKind,
      String auditColumn,
      long lockKey,
      String manualTable,
      String manualId,
      String manualKind,
      String manualAuditColumn) {}

  public static final Source PACKING =
      new Source(
          "packing",
          "t_packing_source_row",
          "v_packing_source_row",
          "t_packing_import_batch",
          "source",
          "packing_source_id",
          47182593L,
          "t_export_registration",
          "registration_id",
          "registration",
          "registration_id");
  public static final Source INVOICE =
      new Source(
          "invoice",
          "t_invoice_source_row",
          "v_invoice_source_row",
          "t_invoice_import_batch",
          "invoice-source",
          "invoice_source_id",
          47182594L,
          "t_invoice_source_row",
          "source_id",
          "invoice-source",
          "invoice_source_id");

  /** A saved (current, imported) row of the contract. */
  public record Saved(
      long id,
      long batch,
      long version,
      boolean edited,
      boolean deleted,
      String owner,
      String canonical,
      String data) {}

  /** A current record of the contract entered by hand; data as shown on screen. */
  public record Manual(long id, long version, String owner, Map<String, Object> data) {}

  /**
   * A contract number written slightly differently from a file contract: records entered by hand
   * (MANUAL), current imported rows (IMPORTED) or another contract of the same file (FILE).
   */
  public record Near(String contractNo, int records, String kind) {}

  public record Plan<T>(
      String contractNo,
      Status status,
      List<T> fileRows,
      List<String> fileCanonical,
      List<Saved> saved,
      List<Manual> manual,
      int purgedRows,
      List<Near> nearContracts) {
    /** File rows that are not saved yet (counting repeated identical rows). */
    public List<T> newRows() {
      return minus(fileCanonical, fileRows, saved.stream().map(Saved::canonical).toList());
    }

    /** Saved rows that the file no longer has. */
    public List<Saved> missingRows() {
      return minus(saved.stream().map(Saved::canonical).toList(), saved, fileCanonical);
    }
  }

  private static final int SHOWN = 50;
  private final NamedParameterJdbcTemplate db;
  private final ObjectMapper json;
  private final ObjectReader exact;

  public ContractRevisions(NamedParameterJdbcTemplate db, ObjectMapper json) {
    this.db = db;
    this.json = json;
    // Keep every decimal digit: amounts are compared exactly.
    this.exact = json.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
  }

  /** Serializes imports of one kind, so two files cannot replace the same contract at once. */
  public void lock(Source source) {
    db.query(
        "SELECT pg_advisory_xact_lock(:key)", Map.of("key", source.lockKey()), rs -> {});
  }

  private String canonical(String data, Set<String> mapped) {
    return ImportContentHashes.canonicalRow(json, exact.readTree(data), mapped);
  }

  /**
   * One plan per contract in file order. With {@code lock}, the saved rows and the records entered
   * by hand are locked until the transaction ends, so the comparison stays valid while the import
   * is saved.
   */
  public <T> List<Plan<T>> plans(
      Source source,
      List<T> rows,
      Function<T, String> contractOf,
      Collection<String> headerLabels,
      boolean lock) {
    Set<String> mapped = ImportContentHashes.mappedColumns(headerLabels);
    Map<String, List<T>> byContract = new LinkedHashMap<>();
    for (T row : rows) byContract.computeIfAbsent(contractOf.apply(row), k -> new ArrayList<>()).add(row);
    Map<String, List<Saved>> saved = new HashMap<>();
    Map<String, List<Manual>> manual = new HashMap<>();
    Map<String, Integer> purged = new HashMap<>();
    Map<Long, Set<String>> batchColumns = new HashMap<>();
    Set<Long> seen = new HashSet<>();
    List<String> contracts = new ArrayList<>(byContract.keySet());
    for (int from = 0; from < contracts.size(); from += 1000) {
      var part = Map.of("c", contracts.subList(from, Math.min(contracts.size(), from + 1000)));
      for (var r :
          db.queryForList(
              "SELECT r.source_id,r.batch_id,r.version,r.contract_no AS base,"
                  + EFFECTIVE
                  + " AS effective,r.overrides<>'{}'::jsonb AS edited,r.deleted_at IS NOT NULL AS"
                  + " deleted,b.created_by,b.header_data::text AS headers,r.data::text AS data FROM "
                  + source.rows()
                  + " r JOIN "
                  + source.batches()
                  + " b ON b.batch_id=r.batch_id WHERE r.superseded_at IS NULL AND b.cancelled_at"
                  + " IS NULL AND (r.contract_no IN (:c) OR"
                  + " r.overrides->>'contractNo' IN (:c)) ORDER BY r.batch_id,r.source_row"
                  + (lock ? " FOR UPDATE OF r" : ""),
              part)) {
        long id = ((Number) r.get("source_id")).longValue();
        if (!seen.add(id)) continue;
        // The number shown on screen when the file has it, otherwise the imported one.
        String shown = (String) r.get("effective");
        String contract = byContract.containsKey(shown) ? shown : (String) r.get("base");
        if (!byContract.containsKey(contract)) continue;
        long batch = ((Number) r.get("batch_id")).longValue();
        Set<String> columns =
            batchColumns.computeIfAbsent(
                batch,
                b -> {
                  Object headers = r.get("headers");
                  if (headers == null) return Set.of();
                  Map<String, String> labels =
                      json.readValue(headers.toString(), new TypeReference<Map<String, String>>() {});
                  return ImportContentHashes.mappedColumns(labels.values());
                });
        String data = r.get("data").toString();
        saved
            .computeIfAbsent(contract, k -> new ArrayList<>())
            .add(
                new Saved(
                    id,
                    batch,
                    ((Number) r.get("version")).longValue(),
                    Boolean.TRUE.equals(r.get("edited")),
                    Boolean.TRUE.equals(r.get("deleted")),
                    (String) r.get("created_by"),
                    canonical(data, columns),
                    data));
      }
      // Rows deleted permanently are gone from the comparison: a file listing them again would look
      // like new rows, so such a contract gets no default choice. Only imported rows of an import
      // that is not cancelled count, and only until the contract is imported again (a person chose
      // then).
      String purgedContract = "a.before_values->'fields'->>'contractNo'";
      for (var r :
          db.queryForList(
              "SELECT "
                  + purgedContract
                  + " AS contract,count(*) AS n FROM t_business_record_audit a JOIN "
                  + source.batches()
                  + " b ON b.batch_id=CAST(a.before_values->>'batchId' AS bigint) WHERE"
                  + " a.action='PURGE' AND a.record_kind=:kind AND b.cancelled_at IS NULL AND "
                  + purgedContract
                  + " IN (:c) AND NOT EXISTS(SELECT 1 FROM "
                  + source.rows()
                  + " l JOIN "
                  + source.batches()
                  + " lb ON lb.batch_id=l.batch_id WHERE lb.cancelled_at IS NULL AND"
                  + " lb.created_at>a.changed_at AND (l.contract_no="
                  + purgedContract
                  + " OR l.overrides->>'contractNo'="
                  + purgedContract
                  + ")) GROUP BY 1",
              new MapSqlParameterSource(part).addValue("kind", source.recordKind())))
        purged.put((String) r.get("contract"), ((Number) r.get("n")).intValue());
      for (var r : db.queryForList(manualSql(source, lock), part))
        manual
            .computeIfAbsent((String) r.get("contract"), k -> new ArrayList<>())
            .add(
                new Manual(
                    ((Number) r.get("id")).longValue(),
                    ((Number) r.get("version")).longValue(),
                    (String) r.get("owner"),
                    PackingSourceView.read(json, r.get("data").toString())));
    }
    Map<String, List<Near>> near = nearContracts(source, byContract);
    List<Plan<T>> plans = new ArrayList<>();
    for (var entry : byContract.entrySet()) {
      List<String> file = new ArrayList<>();
      for (T row : entry.getValue()) file.add(canonical(json.writeValueAsString(row), mapped));
      List<Saved> current = saved.getOrDefault(entry.getKey(), List.of());
      List<Manual> byHand = manual.getOrDefault(entry.getKey(), List.of());
      Status status;
      if (current.isEmpty()) status = byHand.isEmpty() ? Status.NEW : Status.MANUAL;
      else if (sorted(file).equals(sorted(current.stream().map(Saved::canonical).toList())))
        status = Status.SAME;
      else if (current.stream().anyMatch(s -> s.edited() || s.deleted())) status = Status.EDITED;
      else status = Status.CHANGED;
      plans.add(
          new Plan<>(
              entry.getKey(),
              status,
              entry.getValue(),
              file,
              current,
              byHand,
              purged.getOrDefault(entry.getKey(), 0),
              near.getOrDefault(entry.getKey(), List.of())));
    }
    return plans;
  }

  /**
   * A contract number for spotting the same number written differently: full-width / half-width,
   * upper / lower case, spaces and hyphens ("snk-005" and "ＳＮＫ００５" both give SNK005).
   */
  public static String looseContract(String contract) {
    if (contract == null) return "";
    return Normalizer.normalize(contract, Normalizer.Form.NFKC)
        .toUpperCase(Locale.ROOT)
        .replaceAll("[\\s\\-‐‑‒–—―_]", "");
  }

  /** SQL for {@link #looseContract} of a text expression (the same normalization in PostgreSQL). */
  public static String looseSql(String expression) {
    return "upper(regexp_replace(normalize(COALESCE("
        + expression
        + ",''),NFKC),'[[:space:]_‐‑‒–—―-]','','g'))";
  }

  /**
   * Per file contract, the contract numbers that differ only in how they are written: records
   * entered by hand, current imported rows and other contracts of the same file. They are shown,
   * never merged: a person corrects the number or keeps both.
   */
  private Map<String, List<Near>> nearContracts(
      Source source, Map<String, ? extends List<?>> fileRows) {
    Map<String, List<String>> byLoose = new HashMap<>();
    for (String c : fileRows.keySet())
      byLoose.computeIfAbsent(looseContract(c), k -> new ArrayList<>()).add(c);
    Map<String, List<Near>> out = new HashMap<>();
    for (var group : byLoose.values())
      for (String c : group)
        for (String other : group)
          if (!c.equals(other))
            out.computeIfAbsent(c, k -> new ArrayList<>())
                .add(new Near(other, fileRows.get(other).size(), "FILE"));
    String manual =
        source == PACKING
            ? "SELECT contract_no AS contract,count(*) AS n FROM t_export_registration WHERE"
                + " deleted_at IS NULL GROUP BY 1 ORDER BY 1"
            : "SELECT "
                + EFFECTIVE
                + " AS contract,count(*) AS n FROM t_invoice_source_row r WHERE r.batch_id IS"
                + " NULL AND r.deleted_at IS NULL GROUP BY 1 ORDER BY 1";
    String imported =
        "SELECT "
            + EFFECTIVE
            + " AS contract,count(*) AS n FROM "
            + source.rows()
            + " r JOIN "
            + source.batches()
            + " b ON b.batch_id=r.batch_id WHERE r.deleted_at IS NULL AND r.superseded_at IS NULL"
            + " AND b.cancelled_at IS NULL GROUP BY 1 ORDER BY 1";
    for (String kind : List.of("MANUAL", "IMPORTED"))
      for (var r : db.queryForList(kind.equals("MANUAL") ? manual : imported, Map.of())) {
        String written = (String) r.get("contract");
        for (String c : byLoose.getOrDefault(looseContract(written), List.of()))
          if (!c.equals(written))
            out.computeIfAbsent(c, k -> new ArrayList<>())
                .add(new Near(written, ((Number) r.get("n")).intValue(), kind));
      }
    return out;
  }

  /** The contract number of a source row as shown on screen. */
  private static final String EFFECTIVE =
      "COALESCE(r.overrides->>'contractNo',r.contract_no)";

  /** Current records entered by hand, by the contract number shown on screen. */
  private static String manualSql(Source source, boolean lock) {
    String sql =
        source == PACKING
            ? "SELECT r.registration_id AS id,r.version,r.created_by AS owner,r.contract_no AS"
                + " contract,jsonb_build_object('contractNo',r.contract_no,'equipmentName',r.equipment_name,'modelNo',r.model_no,'manufacturer',r.manufacturer,'partName',r.part_name,'quantity',r.quantity::text,'widthMm',r.width_mm::text,'depthMm',r.depth_mm::text,'heightMm',r.height_mm::text,'weightKg',r.weight_kg::text,'volumeM3',r.volume_m3::text,'containerText',r.container_text,'departurePort',r.departure_port,'destinationPort',r.destination_port)::text"
                + " AS data FROM t_export_registration r WHERE r.deleted_at IS NULL AND"
                + " r.contract_no IN (:c)"
            : "SELECT r.source_id AS id,r.version,r.registration_by AS owner,"
                + EFFECTIVE
                + " AS contract,(r.data||r.overrides)::text AS data FROM t_invoice_source_row r"
                + " WHERE r.batch_id IS NULL AND r.deleted_at IS NULL AND ("
                + EFFECTIVE
                + ") IN (:c)";
    return sql + " ORDER BY 1" + (lock ? " FOR UPDATE OF r" : "");
  }

  private static List<String> sorted(List<String> values) {
    List<String> copy = new ArrayList<>(values);
    Collections.sort(copy);
    return copy;
  }

  /** Changes when the file's comparison or any compared saved row or hand-entered record changes. */
  public String token(List<? extends Plan<?>> plans) {
    StringBuilder text = new StringBuilder();
    for (var p : plans) {
      text.append(p.contractNo()).append('\u0000').append(p.status());
      for (var s : p.saved()) text.append('\u0000').append(s.id()).append(':').append(s.version());
      for (var m : p.manual()) text.append('\u0002').append(m.id()).append(':').append(m.version());
      for (var n : p.nearContracts())
        text.append('\u0003')
            .append(n.kind())
            .append(':')
            .append(n.contractNo())
            .append(':')
            .append(n.records());
      text.append('\u0001');
    }
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256")
                  .digest(text.toString().getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * Who may replace: administrators always; a person with the import permission only contracts
   * whose saved rows all come from their own imports and were not edited or deleted on screen, or
   * whose records entered by hand were all registered by them (the same ownership rule as editing
   * a record).
   */
  public boolean canReplace(Plan<?> plan, String actor, boolean admin) {
    if (plan.status() == Status.NEW || plan.status() == Status.SAME) return false;
    if (admin) return true;
    return switch (plan.status()) {
      case CHANGED -> plan.saved().stream().allMatch(s -> actor.equals(s.owner()));
      case MANUAL -> plan.manual().stream().allMatch(m -> actor.equals(m.owner()));
      default -> false;
    };
  }

  /**
   * The choice made when none is submitted: add a new contract, skip an identical one, and add the
   * new rows when the file only adds rows to the saved ones (nothing saved goes missing, so adding
   * gives the same result as replacing and keeps the on-screen corrections). Otherwise none, also
   * when rows of the contract were deleted permanently (the file may list them again) or records
   * entered by hand have a similarly written contract number (they may be the same contract).
   */
  public static Action defaultAction(Plan<?> plan) {
    if ((plan.purgedRows() > 0 || !plan.nearContracts().isEmpty()) && plan.status() != Status.SAME)
      return null;
    return switch (plan.status()) {
      case NEW -> Action.ADD;
      case SAME -> Action.SKIP;
      case CHANGED, EDITED ->
          plan.missingRows().isEmpty() && !plan.newRows().isEmpty() ? Action.ADD : null;
      case MANUAL -> null;
    };
  }

  /** The rows to save for a decision: all for a replacement, otherwise those not saved yet. */
  public static <T> List<T> rowsToSave(Plan<T> plan, Action action) {
    return switch (action) {
      case REPLACE -> plan.fileRows();
      case ADD -> plan.newRows();
      case SKIP -> List.of();
    };
  }

  /** Rows in one list and not in the other, counting repeated identical rows. */
  private static <R> List<R> minus(List<String> keys, List<R> values, List<String> remove) {
    Map<String, Integer> left = new HashMap<>();
    for (String k : remove) left.merge(k, 1, Integer::sum);
    List<R> out = new ArrayList<>();
    for (int i = 0; i < keys.size(); i++) {
      Integer n = left.get(keys.get(i));
      if (n != null && n > 0) left.put(keys.get(i), n - 1);
      else out.add(values.get(i));
    }
    return out;
  }

  /** The preview of one plan: status, sizes and the rows that would come and go. */
  public Map<String, Object> describe(Plan<?> plan, String actor, boolean admin) {
    List<?> added = plan.newRows();
    List<Saved> removed = plan.missingRows();
    Action fallback = defaultAction(plan);
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("contractNo", plan.contractNo());
    out.put("status", plan.status().name());
    out.put("fileRows", plan.fileRows().size());
    out.put("savedRows", plan.saved().size());
    out.put(
        "savedBatches", plan.saved().stream().map(Saved::batch).distinct().sorted().toList());
    out.put("editedRows", plan.saved().stream().filter(Saved::edited).count());
    out.put("deletedRows", plan.saved().stream().filter(Saved::deleted).count());
    out.put("manualRows", plan.manual().size());
    out.put("purgedRows", plan.purgedRows());
    out.put("nearContracts", plan.nearContracts());
    out.put("unchangedRows", plan.fileRows().size() - added.size());
    out.put("addedCount", added.size());
    out.put("removedCount", removed.size());
    out.put("canReplace", canReplace(plan, actor, admin));
    out.put("canAdd", !added.isEmpty());
    out.put("defaultAction", fallback == null ? null : fallback.name());
    if (plan.status() != Status.SAME && (plan.status() != Status.NEW || fallback == null)) {
      List<Map<String, Object>> addedRows = new ArrayList<>();
      for (Object row : added.subList(0, Math.min(SHOWN, added.size())))
        addedRows.add(PackingSourceView.read(json, json.writeValueAsString(row)));
      List<Map<String, Object>> removedRows = new ArrayList<>();
      for (Saved s : removed.subList(0, Math.min(SHOWN, removed.size()))) {
        var row = PackingSourceView.read(json, s.data());
        row.put("sourceId", s.id());
        row.put("batchId", s.batch());
        row.put("edited", s.edited());
        row.put("deleted", s.deleted());
        removedRows.add(row);
      }
      out.put("addedRows", addedRows);
      out.put("removedRows", removedRows);
      List<Map<String, Object>> manualRecords = new ArrayList<>();
      for (Manual m : plan.manual().subList(0, Math.min(SHOWN, plan.manual().size()))) {
        var row = new LinkedHashMap<>(m.data());
        row.put("manualId", m.id());
        manualRecords.add(row);
      }
      out.put("manualRecords", manualRecords);
    }
    return out;
  }

  /**
   * Checks the submitted choices. Missing choices take {@link #defaultAction}; a contract without
   * one (saved rows that would go missing, or records entered by hand) needs an explicit choice.
   */
  public Map<String, Action> decide(
      List<? extends Plan<?>> plans, String decisions, String actor, boolean admin) {
    Map<String, String> chosen;
    try {
      chosen =
          decisions == null || decisions.isBlank()
              ? Map.of()
              : json.readValue(decisions, new TypeReference<Map<String, String>>() {});
    } catch (RuntimeException e) {
      throw WorkbookSourceSupport.bad("契約ごとの取込方法を確認してください");
    }
    Set<String> known = new HashSet<>();
    Map<String, Action> result = new LinkedHashMap<>();
    int undecided = 0;
    for (var plan : plans) {
      known.add(plan.contractNo());
      String value = chosen.get(plan.contractNo());
      Action action;
      try {
        action = value == null ? defaultAction(plan) : Action.valueOf(value);
      } catch (IllegalArgumentException e) {
        throw WorkbookSourceSupport.bad("契約ごとの取込方法を確認してください");
      }
      if (action == null) undecided++;
      else if (plan.status() == Status.SAME && action != Action.SKIP)
        throw WorkbookSourceSupport.bad("登録済みと同じ内容の契約は追加・置換できません");
      else if (plan.status() == Status.NEW && action == Action.REPLACE)
        throw WorkbookSourceSupport.bad("新しい契約は置換できません");
      else if (action == Action.ADD && plan.newRows().isEmpty())
        throw WorkbookSourceSupport.bad(
            "追加する行がありません（今回の資料の行は全て登録済みです）。置換かスキップを選択してください：" + plan.contractNo());
      else if (action == Action.REPLACE && !canReplace(plan, actor, admin))
        throw new ResponseStatusException(
            HttpStatus.FORBIDDEN,
            switch (plan.status()) {
              case EDITED -> "画面で修正・削除された明細を含む契約の置換には管理者権限が必要です：" + plan.contractNo();
              case MANUAL -> "他の利用者が手入力した記録を含む契約の置換には管理者権限が必要です：" + plan.contractNo();
              default -> "他の利用者が取り込んだ明細を含む契約の置換には管理者権限が必要です：" + plan.contractNo();
            });
      result.put(plan.contractNo(), action);
    }
    if (!known.containsAll(chosen.keySet())) throw WorkbookSourceSupport.bad("契約ごとの取込方法を確認してください");
    if (undecided > 0)
      throw WorkbookSourceSupport.bad(
          "内容が変わった契約、または手入力の記録がある契約 " + undecided + " 件の取込方法（追加・置換・スキップ）を選択してください");
    return result;
  }

  /** Hides the compared saved rows of a replaced contract; they keep pointing to the new import. */
  public int supersede(Source source, Plan<?> plan, long batch) {
    if (plan.saved().isEmpty()) return 0;
    int n =
        db.update(
            "UPDATE "
                + source.rows()
                + " SET superseded_at=CURRENT_TIMESTAMP,superseded_by_batch=:batch WHERE source_id"
                + " IN (:ids) AND superseded_at IS NULL",
            new MapSqlParameterSource("batch", batch)
                .addValue("ids", plan.saved().stream().map(Saved::id).toList()));
    if (n != plan.saved().size())
      throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変わりました。再度プレビューしてください");
    return n;
  }

  /**
   * Replacing a contract known only from records entered by hand: they become deleted (restorable,
   * with a DELETE entry in the change history like a deletion on screen) and remember the import,
   * so cancelling it shows them again.
   */
  public int replaceManual(Source source, Plan<?> plan, long batch, String actor) {
    if (plan.status() != Status.MANUAL || plan.manual().isEmpty()) return 0;
    var args =
        new MapSqlParameterSource("ids", plan.manual().stream().map(Manual::id).toList())
            .addValue("batch", batch)
            .addValue("actor", actor)
            .addValue("kind", source.manualKind());
    db.update(
        "INSERT INTO t_business_record_audit(record_kind,record_id,"
            + source.manualAuditColumn()
            + ",action,record_version,before_values,after_values,changed_by) SELECT"
            + " :kind,v.id,v.id,'DELETE',v.version+1,v.fields,v.fields,:actor FROM ("
            + manualValues(source)
            + ") v WHERE v.id IN (:ids)",
        args);
    int n =
        db.update(
            "UPDATE "
                + source.manualTable()
                + " SET deleted_at=CURRENT_TIMESTAMP,deleted_by=:actor,deleted_by_import=:batch,"
                + "version=version+1,updated_by=:actor,updated_at=CURRENT_TIMESTAMP WHERE "
                + source.manualId()
                + " IN (:ids) AND deleted_at IS NULL",
            args);
    if (n != plan.manual().size())
      throw new ResponseStatusException(HttpStatus.CONFLICT, "登録済みデータが変わりました。再度プレビューしてください");
    return n;
  }

  /**
   * Records entered by hand (id, version, deleted_by_import) with their business fields as the
   * change history keeps them.
   */
  static String manualValues(Source source) {
    return source == PACKING
        ? "SELECT registration_id AS id,version,deleted_by_import,deleted_at,jsonb_build_object('contractNo',contract_no,'equipmentName',equipment_name,'modelNo',model_no,'manufacturer',manufacturer,'partName',part_name,'quantity',quantity::text,'widthMm',width_mm::text,'depthMm',depth_mm::text,'heightMm',height_mm::text,'weightKg',weight_kg::text,'volumeM3',volume_m3::text,'containerText',container_text,'departurePort',departure_port,'destinationPort',destination_port)"
            + " AS fields FROM t_export_registration"
        : "SELECT r.source_id AS id,r.version,r.deleted_by_import,r.deleted_at,v.data-'rawCells'-'warnings'-'errors'"
            + " AS fields FROM t_invoice_source_row r JOIN v_invoice_source_row v ON"
            + " v.source_id=r.source_id WHERE r.batch_id IS NULL";
  }

  /** The import's record of what happened to each contract of the file. */
  public String actions(List<? extends Plan<?>> plans, Map<String, Action> actions) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (var p : plans) {
      Action action = actions.get(p.contractNo());
      out.put(
          p.contractNo(),
          Map.of(
              "status", p.status().name(),
              "action", action.name(),
              "fileRows", p.fileRows().size(),
              "savedRows", rowsToSave(p, action).size(),
              "replacedRows", action == Action.REPLACE ? p.saved().size() : 0,
              "replacedManualRecords",
                  action == Action.REPLACE && p.status() == Status.MANUAL ? p.manual().size() : 0));
    }
    return json.writeValueAsString(out);
  }
}
