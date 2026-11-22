package jp.co.tradeplatform.deadline;

import static org.junit.jupiter.api.Assertions.*;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class DeadlineStatusTest {
  private static final LocalDate TODAY = LocalDate.of(2026, 11, 20);

  @Test
  void completedOrUndatedRecordsNeverRemind() {
    assertNull(DeadlineStatus.stage(null, null, TODAY));
    assertNull(DeadlineStatus.stage(TODAY.minusDays(10), TODAY.minusDays(12), TODAY));
  }

  @Test
  void stagesFollowTheAgreedWindows() {
    assertEquals(
        DeadlineStatus.Stage.OVERDUE, DeadlineStatus.stage(TODAY.minusDays(1), null, TODAY));
    assertEquals(DeadlineStatus.Stage.FINAL, DeadlineStatus.stage(TODAY, null, TODAY));
    assertEquals(DeadlineStatus.Stage.FINAL, DeadlineStatus.stage(TODAY.plusDays(7), null, TODAY));
    assertEquals(DeadlineStatus.Stage.FIRST, DeadlineStatus.stage(TODAY.plusDays(8), null, TODAY));
    assertEquals(DeadlineStatus.Stage.FIRST, DeadlineStatus.stage(TODAY.plusDays(30), null, TODAY));
    assertNull(DeadlineStatus.stage(TODAY.plusDays(31), null, TODAY));
  }
}
