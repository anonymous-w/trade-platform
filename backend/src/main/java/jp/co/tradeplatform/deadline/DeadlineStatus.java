package jp.co.tradeplatform.deadline;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;

/**
 * Reminder status of the yearly monitoring records, based only on the dates recorded in the system.
 * It is a reminder, not a legal judgement of the monitoring obligation. A year counts as completed
 * when a completion date was imported or entered manually.
 */
public final class DeadlineStatus {
  private DeadlineStatus() {}

  /** Business calendar: the company works in Japan time. */
  public static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Tokyo");

  /** "Due soon" window agreed with the user (2026-11-20). */
  public static final int SOON_DAYS = 30;

  /** Second, closer reminder. */
  public static final int FINAL_REMINDER_DAYS = 7;

  public static LocalDate today() {
    return LocalDate.now(BUSINESS_ZONE);
  }

  /** Reminder stage for one yearly record, or null when nothing should be sent. */
  public enum Stage {
    OVERDUE,
    FINAL,
    FIRST
  }

  public static Stage stage(LocalDate due, LocalDate completed, LocalDate today) {
    if (due == null || completed != null) return null;
    long days = ChronoUnit.DAYS.between(today, due);
    if (days < 0) return Stage.OVERDUE;
    if (days <= FINAL_REMINDER_DAYS) return Stage.FINAL;
    if (days <= SOON_DAYS) return Stage.FIRST;
    return null;
  }

  /**
   * SQL expression for a permit's status from the lateral "dl" aggregate (overdue_count,
   * next_due_date, tracked_count) and the :today / :soon parameters.
   */
  public static final String STATUS_SQL =
      " "
          + """
          CASE WHEN dl.overdue_count>0 THEN 'OVERDUE'
               WHEN dl.next_due_date<=CAST(:soon AS date) THEN 'SOON'
               WHEN dl.next_due_date IS NOT NULL THEN 'SCHEDULED'
               WHEN dl.tracked_count>0 THEN 'DONE'
               ELSE 'NONE' END\
          """;

  /**
   * Per-permit aggregate over v_deadline_year; completion = manual or imported completion date that
   * has been reached (a future completion date, e.g. a plan entered in the wrong column, does not stop
   * the reminders).
   */
  public static final String LATERAL_SQL =
      " "
          + """
          LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE y.source_due_date IS NOT NULL) AS tracked_count,
                  count(*) FILTER (WHERE y.source_due_date IS NOT NULL AND (COALESCE(y.manual_completed_date,y.source_completed_date) IS NULL OR COALESCE(y.manual_completed_date,y.source_completed_date)>CAST(:today AS date))
                                     AND y.source_due_date<CAST(:today AS date)) AS overdue_count,
                  min(y.source_due_date) FILTER (WHERE y.source_due_date IS NOT NULL AND (COALESCE(y.manual_completed_date,y.source_completed_date) IS NULL OR COALESCE(y.manual_completed_date,y.source_completed_date)>CAST(:today AS date))) AS next_due_date,
                  (array_agg(y.year_no ORDER BY y.source_due_date) FILTER (WHERE y.source_due_date IS NOT NULL
                     AND (COALESCE(y.manual_completed_date,y.source_completed_date) IS NULL OR COALESCE(y.manual_completed_date,y.source_completed_date)>CAST(:today AS date))))[1] AS next_due_year
           FROM v_deadline_year y WHERE y.permit_id=p.permit_id) dl ON TRUE\
          """;
}
