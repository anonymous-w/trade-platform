package jp.co.tradeplatform.export;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class ManualAmountCalculationTest {
  @Test
  void exactDecimalProductWithoutRounding() {
    assertEquals("30", ManualRegistrationController.calculatedTotal("3", "10"));
    assertEquals("0.02", ManualRegistrationController.calculatedTotal("0.1", "0.2"));
    assertEquals(
        "3086.28086419725", ManualRegistrationController.calculatedTotal("2.5", "1234.5123456789"));
    assertEquals(
        "18014398509481986.2469135780246913578",
        ManualRegistrationController.calculatedTotal("2", "9007199254740993.1234567890123456789"));
    assertEquals("0", ManualRegistrationController.calculatedTotal("1.25", "0"));
  }

  @Test
  void noInventedZeroOrSilentOverflow() {
    assertThrows(Exception.class, () -> ManualRegistrationController.calculatedTotal("1", null));
    assertThrows(Exception.class, () -> ManualRegistrationController.calculatedTotal(null, "1"));
    assertThrows(
        Exception.class,
        () ->
            ManualRegistrationController.calculatedTotal(
                "999999999999999999999999", "999999999999999999999999"));
    assertThrows(
        Exception.class,
        () ->
            ManualRegistrationController.calculatedTotal(
                "0.000000000000000000000000000001", "0.1"));
  }
}
