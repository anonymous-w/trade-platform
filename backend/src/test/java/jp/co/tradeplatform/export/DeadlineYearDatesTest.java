package jp.co.tradeplatform.export;

import static org.junit.jupiter.api.Assertions.*;

import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class DeadlineYearDatesTest {
  private static final LocalDate TODAY = LocalDate.of(2026, 11, 20);

  @Test
  void everyYearHasEditableDueDatePlannedDateAndCompletionDate() {
    var keys =
        BusinessRecordController.schema("deadline").stream()
            .map(BusinessRecordController.Field::key)
            .toList();
    for (int year = 1; year <= 5; year++)
      for (String part : new String[] {"Text", "Due", "Planned", "Completed"})
        assertTrue(keys.contains("year" + year + part));
    var completed =
        BusinessRecordController.schema("deadline").stream()
            .filter(f -> f.key().equals("year2Completed"))
            .findFirst()
            .orElseThrow();
    assertTrue(completed.date());
    assertEquals("2026-01-31", BusinessRecordController.validated(completed, "2026-01-31"));
    assertThrows(
        ResponseStatusException.class,
        () -> BusinessRecordController.validated(completed, "2026/01/31"));
  }

  @Test
  void completionDatesMustNotBeInTheFuture() {
    BusinessRecordController.checkYearDates(
        Map.of("year1Completed", "2026-11-20", "year2Due", "2027-01-31"), TODAY);
    var error =
        assertThrows(
            ResponseStatusException.class,
            () ->
                BusinessRecordController.checkYearDates(
                    Map.of("year3Completed", "2026-11-21"), TODAY));
    assertTrue(error.getReason().contains("3年目"));
  }
}
