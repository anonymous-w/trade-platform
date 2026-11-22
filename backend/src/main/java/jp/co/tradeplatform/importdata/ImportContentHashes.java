package jp.co.tradeplatform.importdata;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
        raw.fields()
            .forEachRemaining(
                e -> {
                  if (!mapped.contains(e.getKey()))
                    extra.set(e.getKey(), e.getValue().path("value"));
                });
      if (!extra.isEmpty()) node.set("unmappedSourceValues", extra);
      List<String> keys = new ArrayList<>();
      node.fieldNames().forEachRemaining(keys::add);
      for (String key : keys)
        if (node.get(key).isNumber())
          node.put(key, node.get(key).decimalValue().stripTrailingZeros().toPlainString());
      canonical.add(json.writeValueAsString(node));
    }
    Collections.sort(canonical);
    return hash(json.writeValueAsBytes(canonical));
  }
}
