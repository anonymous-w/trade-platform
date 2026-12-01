package jp.co.tradeplatform.importdata;

import tools.jackson.databind.*;
import tools.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.security.*;
import java.util.*;

/** Compare source meaning independently of ZIP timestamps, filename, style and row order. */
public final class ImportContentHashes {
  private ImportContentHashes() {}

  public static String hash(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  public static String rows(ObjectMapper json, List<?> rows, Map<String, String> headers)
      throws IOException {
    Set<String> mapped = new HashSet<>();
    for (String label : headers.values()) {
      int colon = label.indexOf('：');
      if (colon > 0) mapped.add(label.substring(0, colon));
    }
    List<String> canonical = new ArrayList<>();
    for (Object row : rows) {
      ObjectNode node = json.valueToTree(row);
      JsonNode raw = node.remove("rawCells");
      node.remove(List.of("sourceRow", "warnings", "errors"));
      ObjectNode extra = json.createObjectNode();
      if (raw != null)
        raw.properties()
            .forEach(
                e -> {
                  if (!mapped.contains(e.getKey()))
                    extra.set(e.getKey(), e.getValue().path("value"));
                });
      if (!extra.isEmpty()) node.set("unmappedSourceValues", extra);
      List<String> keys = new ArrayList<>(node.propertyNames());
      for (String key : keys)
        if (node.get(key).isNumber())
          node.put(key, node.get(key).decimalValue().stripTrailingZeros().toPlainString());
      canonical.add(json.writeValueAsString(node));
    }
    Collections.sort(canonical);
    return hash(json.writeValueAsBytes(canonical));
  }

  /** Column letters that a header map assigns to named fields ("B：契約番号" → B). */
  public static Set<String> mappedColumns(Collection<String> labels) {
    Set<String> mapped = new HashSet<>();
    for (String label : labels)
      for (String part : label.split(" / ")) {
        int colon = part.indexOf('：');
        if (colon > 0) mapped.add(part.substring(0, colon).strip());
      }
    return mapped;
  }

  /**
   * One row as comparable text: the business fields plus the values of unmapped source columns.
   * Position is ignored: the Excel row and the item number within the contract (序号 / NO), which
   * shift when a row is inserted or two shipments are listed together. The contract number is left
   * out too: rows are compared within one contract, and a number corrected on screen (or in Excel)
   * must not make the same row look different. Warnings and cell details
   * (formulas, formats) are ignored too, numbers are normalised (1.50 = 1.5, and 16-17 significant
   * digits to the 15 that Excel shows) and keys are sorted,
   * so a row read from a workbook and the same row read back from the database (jsonb reorders
   * keys) give the same text.
   */
  public static String canonicalRow(ObjectMapper json, JsonNode row, Set<String> mapped) {
    ObjectNode node = (ObjectNode) row.deepCopy();
    JsonNode raw = node.remove("rawCells");
    node.remove(List.of("sourceRow", "sequenceNo", "contractNo", "warnings", "errors"));
    TreeMap<String, Object> extra = new TreeMap<>();
    if (raw != null)
      raw.properties()
          .forEach(
              e -> {
                if (!mapped.contains(e.getKey()))
                  extra.put(e.getKey(), plain(e.getValue().path("value")));
              });
    @SuppressWarnings("unchecked")
    var sorted = (Map<String, Object>) plain(node);
    if (!extra.isEmpty()) sorted.put("unmappedSourceValues", extra);
    return json.writeValueAsString(sorted);
  }

  private static Object plain(JsonNode n) {
    if (n == null || n.isNull() || n.isMissingNode()) return null;
    if (n.isObject()) {
      TreeMap<String, Object> out = new TreeMap<>();
      n.properties().forEach(e -> out.put(e.getKey(), plain(e.getValue())));
      return out;
    }
    if (n.isArray()) {
      List<Object> out = new ArrayList<>();
      n.forEach(v -> out.add(plain(v)));
      return out;
    }
    // 15 significant digits like Excel: rows saved before V19 kept the 17-digit text.
    if (n.isNumber())
      return WorkbookSourceSupport.excel15(n.decimalValue()).stripTrailingZeros().toPlainString();
    if (n.isBoolean()) return n.booleanValue();
    return n.asText();
  }
}
