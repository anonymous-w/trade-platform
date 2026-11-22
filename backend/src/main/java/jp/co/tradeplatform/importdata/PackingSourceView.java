package jp.co.tradeplatform.importdata;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

/** API-only representation; archive JSON, parser values and import hashes remain unchanged. */
public final class PackingSourceView {
  private PackingSourceView() {}

  public static Map<String, Object> read(ObjectMapper json, String source)
      throws JsonProcessingException {
    Map<String, Object> row =
        json.readerFor(new TypeReference<LinkedHashMap<String, Object>>() {})
            .with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
            .readValue(source);
    for (String field :
        new String[] {
          "quantity",
          "widthMm",
          "depthMm",
          "heightMm",
          "weightKg",
          "volumeM3",
          "freightAmount",
          "unitPrice",
          "total",
          "contractTotal"
        }) {
      Object value = row.get(field);
      if (value instanceof BigDecimal decimal) row.put(field, decimal.toPlainString());
      else if (value instanceof Number) row.put(field, value.toString());
    }
    return row;
  }
}
