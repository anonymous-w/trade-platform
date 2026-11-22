package jp.co.tradeplatform.importdata;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.Test;

class PackingSourceViewTest {
  @Test
  void exactDecimalsAndNullsSurviveBrowserTransport() throws Exception {
    var row =
        PackingSourceView.read(
            new ObjectMapper(),
            """
            {"sourceRow":2180,"quantity":1.250000,"volumeM3":6.2054999999999998,
             "widthMm":1500,"weightKg":null,"warnings":[],"rawCells":{"M":{"value":"6.2054999999999998","formula":"ROUNDUP(...)"}}}
            """);
    assertEquals("1.250000", row.get("quantity"));
    assertEquals("6.2054999999999998", row.get("volumeM3"));
    assertEquals("1500", row.get("widthMm"));
    assertNull(row.get("weightKg"));
    assertFalse(row.containsKey("depthMm"));
    assertEquals(2180, row.get("sourceRow"));
    assertEquals(
        "6.2054999999999998",
        ((Map<?, ?>) ((Map<?, ?>) row.get("rawCells")).get("M")).get("value"));
  }

  @Test
  void existingTextValuesAreNotConvertedOrRounded() throws Exception {
    var row =
        PackingSourceView.read(
            new ObjectMapper(),
            """
            {"quantity":"1.250000","volumeM3":"0.000000000000000123456789","widthMm":"","sourceId":5}
            """);
    assertEquals("1.250000", row.get("quantity"));
    assertEquals("0.000000000000000123456789", row.get("volumeM3"));
    assertEquals("", row.get("widthMm"));
    assertEquals(5, row.get("sourceId"));
  }
}
