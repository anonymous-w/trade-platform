package jp.co.tradeplatform.export;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class BusinessExportSortTest {
  @Test
  void onlyWhitelistedColumnsForTheListTypeAreAccepted() {
    assertEquals("contract_no", BusinessExportController.sortExpression("packing", "contract"));
    assertNotNull(BusinessExportController.sortExpression("invoice", "amount"));
    assertNotNull(BusinessExportController.sortExpression("packing", "weight"));
    assertNull(BusinessExportController.sortExpression("packing", "amount"));
    assertNull(BusinessExportController.sortExpression("invoice", "weight"));
    assertNull(BusinessExportController.sortExpression("invoice", "contract_no; DROP TABLE x"));
  }

  @Test
  void numericColumnsIgnoreNonNumericText() {
    String expression = BusinessExportController.sortExpression("invoice", "quantity");
    assertTrue(expression.startsWith("CASE WHEN quantity ~"));
    assertTrue(expression.contains("CAST(quantity AS numeric)"));
  }
}
