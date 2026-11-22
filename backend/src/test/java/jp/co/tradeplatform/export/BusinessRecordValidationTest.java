package jp.co.tradeplatform.export;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class BusinessRecordValidationTest {
  private BusinessRecordController.Field field(String key) {
    return BusinessRecordController.schema("invoice-source").stream()
        .filter(f -> f.key().equals(key))
        .findFirst()
        .orElseThrow();
  }

  @Test
  void moneyUsesExactDecimalTextAndNullIsNotZero() {
    assertEquals(
        "12345678901234567890.12345678901234567890",
        BusinessRecordController.validated(
            field("unitPrice"), "12345678901234567890.12345678901234567890"));
    assertNull(BusinessRecordController.validated(field("unitPrice"), ""));
    assertEquals("0", BusinessRecordController.validated(field("unitPrice"), "0"));
  }

  @Test
  void invalidNumbersNeverBecomeZeroOrAnExponent() {
    for (String value :
        new String[] {
          "-1", "1e3", "1,000", "10kg", "abc", "99999999999999999999999999.12345678901234567890"
        })
      assertThrows(
          Exception.class, () -> BusinessRecordController.validated(field("unitPrice"), value));
    assertThrows(Exception.class, () -> BusinessRecordController.validated(field("quantity"), "0"));
    assertThrows(Exception.class, () -> BusinessRecordController.validated(field("quantity"), ""));
  }

  @Test
  void sourceTextPreservesNewlinesButIdentifiersCannotContainControls() {
    assertEquals("機械\nMachine", BusinessRecordController.validated(field("goods"), "機械\nMachine"));
    assertThrows(
        Exception.class, () -> BusinessRecordController.validated(field("contractNo"), "C\n123"));
    assertThrows(
        Exception.class, () -> BusinessRecordController.validated(field("goods"), "A\u0000B"));
    assertFalse(
        BusinessRecordController.schema("source").stream()
            .anyMatch(f -> f.key().equals("rawCells") || f.key().equals("version")));
  }

  @Test
  void monitoringDatesAreStrictAndAnnualTextIsNeverInferred() {
    var fields = BusinessRecordController.schema("deadline");
    var date = fields.stream().filter(f -> f.key().equals("validUntil")).findFirst().orElseThrow();
    assertEquals("2028-02-29", BusinessRecordController.validated(date, "2028-02-29"));
    assertThrows(Exception.class, () -> BusinessRecordController.validated(date, "2026-02-31"));
    var annual = fields.stream().filter(f -> f.key().equals("year1Text")).findFirst().orElseThrow();
    assertEquals(
        "  未定\n２０２８年３月頃  ", BusinessRecordController.validated(annual, "  未定\n２０２８年３月頃  "));
    assertFalse(annual.date());
  }
}
