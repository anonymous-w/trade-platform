package jp.co.tradeplatform.common;

import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.Test;

class SearchExportValueAdviceTest {
  @Test
  void keepsDecimalDigitsAndNullsAndNestedValues() {
    var source = new LinkedHashMap<String, Object>();
    source.put("amount", new BigDecimal("9007199254740993.123456789012345678"));
    source.put("blank", null);
    source.put("id", 17L);
    source.put("nested", List.of(new BigDecimal("0.000000000000000001")));
    var output = (Map<?, ?>) SearchExportValueAdvice.asText(source);
    assertEquals("9007199254740993.123456789012345678", output.get("amount"));
    assertNull(output.get("blank"));
    assertEquals("17", output.get("id"));
    assertEquals(List.of("0.000000000000000001"), output.get("nested"));
    assertInstanceOf(BigDecimal.class, source.get("amount"));
  }
}
