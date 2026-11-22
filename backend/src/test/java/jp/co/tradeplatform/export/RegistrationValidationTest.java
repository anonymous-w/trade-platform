package jp.co.tradeplatform.export;

import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class RegistrationValidationTest {
  @Test
  void optionalBlankStaysNullAndDecimalsAreNotRounded() {
    assertNull(RegistrationController.number("", "重量", false));
    assertNull(RegistrationController.number(null, "体積", false));
    assertEquals(
        new BigDecimal("0.123456"), RegistrationController.number("0.123456", "体積", false));
    assertEquals(
        new BigDecimal("12.340000"), RegistrationController.number("12.340000", "数量", true));
  }

  @Test
  void rejectsMissingAndNonPositiveRequiredNumbers() {
    for (String s : new String[] {"", " ", "0", "0.000000", "-1"})
      assertThrows(
          ResponseStatusException.class, () -> RegistrationController.number(s, "数量", true));
  }

  @Test
  void rejectsExponentsCommasUnitsAndPrecisionLoss() {
    for (String s :
        new String[] {
          "1e3", "1,000", "1 kg", "NaN", "Infinity", "+1", "1.1234567", "1000000000000", ".5", "1."
        })
      assertThrows(
          ResponseStatusException.class, () -> RegistrationController.number(s, "重量", false));
  }

  @Test
  void requiredTextAndLengthAreEnforced() {
    assertThrows(
        ResponseStatusException.class, () -> RegistrationController.text(" ", "契約番号", 50, true));
    assertThrows(
        ResponseStatusException.class,
        () -> RegistrationController.text("a".repeat(51), "契約番号", 50, true));
    assertThrows(
        ResponseStatusException.class,
        () -> RegistrationController.text("a\nb", "設備名称", 300, true));
    assertEquals("C-001", RegistrationController.text(" C-001 ", "契約番号", 50, true));
    assertNull(RegistrationController.text(" ", "メーカー", 200, false));
  }
}
