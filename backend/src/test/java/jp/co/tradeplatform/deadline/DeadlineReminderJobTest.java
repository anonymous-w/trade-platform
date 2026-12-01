package jp.co.tradeplatform.deadline;

import static org.junit.jupiter.api.Assertions.*;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class DeadlineReminderJobTest {
  private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);

  @Test
  void anOverdueYearWithoutACompletionDateSaysSo() {
    var d = new DeadlineReminderJob.Due(1, 2, LocalDate.of(2026, 11, 30), "C-1", "P-1", null);
    String text = DeadlineReminderJob.message(d, DeadlineStatus.Stage.OVERDUE, TODAY);
    assertTrue(text.startsWith("【期限超過】"));
    assertTrue(text.contains("完了日が記録されていません"));
  }

  @Test
  void reportAndExpiryDatesAreNamed() {
    var report = new DeadlineReminderJob.DateDue(1, "REPORT", LocalDate.of(2026, 12, 11), "C-1", "P-1");
    assertTrue(DeadlineReminderJob.message(report, TODAY).startsWith("【報告提出期限まで10日】"));
    assertTrue(DeadlineReminderJob.message(report, TODAY).contains("設置完了報告の提出期限は 2026-12-11"));
    var expiry = new DeadlineReminderJob.DateDue(1, "EXPIRY", TODAY, "C-1", "P-1");
    assertTrue(DeadlineReminderJob.message(expiry, TODAY).startsWith("【本日が有効期限】"));
  }

  @Test
  void aCompletionDateInTheFutureIsNamedInsteadOfMissing() {
    var future = LocalDate.of(2027, 1, 10);
    var d = new DeadlineReminderJob.Due(1, 2, LocalDate.of(2026, 11, 30), "C-1", "P-1", future);
    String text = DeadlineReminderJob.message(d, DeadlineStatus.Stage.OVERDUE, TODAY);
    assertFalse(text.contains("完了日が記録されていません"));
    assertTrue(text.contains("完了日が未来の日付（2027-01-10）"));
    var soon = new DeadlineReminderJob.Due(1, 3, LocalDate.of(2026, 12, 5), "C-1", "P-1", future);
    assertTrue(
        DeadlineReminderJob.message(soon, DeadlineStatus.Stage.FINAL, TODAY)
            .contains("未完了として扱っています"));
  }
}
