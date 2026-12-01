package jp.co.tradeplatform.deadline;

import java.sql.Date;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import jp.co.tradeplatform.notification.NotificationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Sends in-app reminders for yearly monitoring records: once when a record enters the 30-day
 * window, once at 7 days, and once when it becomes overdue without a completion date. The report
 * due date (設置完了報告提出期限) and the permit expiry (有効期限) of a record are reminded 30 and 7
 * days before; there is no completion for them in the system, so nothing after the date. Every enabled
 * user is notified; the notification key makes each stage of each record arrive only once per user.
 */
@Component
public class DeadlineReminderJob {
  private static final Logger log = LoggerFactory.getLogger(DeadlineReminderJob.class);
  private final JdbcTemplate db;
  private final NotificationService notifications;

  public DeadlineReminderJob(JdbcTemplate db, NotificationService notifications) {
    this.db = db;
    this.notifications = notifications;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void onStartup() {
    run();
  }

  @Scheduled(cron = "0 0 8 * * *", zone = "Asia/Tokyo")
  public void daily() {
    run();
  }

  /** completed: a completion date after today (it does not complete the year yet), or null. */
  record Due(
      long permitId,
      int year,
      LocalDate due,
      String contractNo,
      String permitNo,
      LocalDate completed) {}

  /** A report due date (REPORT) or permit expiry (EXPIRY) of a monitoring record. */
  record DateDue(long permitId, String kind, LocalDate date, String contractNo, String permitNo) {}

  public int run() {
    try {
      LocalDate today = DeadlineStatus.today();
      List<Due> items =
          db.query(
              """
              SELECT y.permit_id,y.year_no,y.source_due_date,p.contract_no,p.export_permit_no,
                COALESCE(y.manual_completed_date,y.source_completed_date)
              FROM v_deadline_year y JOIN v_deadline_permit p ON p.permit_id=y.permit_id
              WHERE p.deleted_at IS NULL AND y.source_due_date IS NOT NULL
                AND (COALESCE(y.manual_completed_date,y.source_completed_date) IS NULL
                     OR COALESCE(y.manual_completed_date,y.source_completed_date)>?)
                AND y.source_due_date<=?
              ORDER BY y.source_due_date,y.permit_id,y.year_no
              """,
              (rs, n) ->
                  new Due(
                      rs.getLong(1),
                      rs.getInt(2),
                      rs.getDate(3).toLocalDate(),
                      rs.getString(4),
                      rs.getString(5),
                      rs.getDate(6) == null ? null : rs.getDate(6).toLocalDate()),
              Date.valueOf(today),
              Date.valueOf(today.plusDays(DeadlineStatus.SOON_DAYS)));
      List<String> users =
          db.queryForList(
              "SELECT user_id FROM m_user WHERE enabled_flg ORDER BY user_id", String.class);
      int sent = 0;
      for (Due d : items) {
        var stage = DeadlineStatus.stage(d.due(), null, today);
        if (stage == null) continue;
        String key =
            "deadline:"
                + stage.name().toLowerCase()
                + ":"
                + d.permitId()
                + ":"
                + d.year()
                + ":"
                + d.due();
        String message = message(d, stage, today);
        for (String user : users) {
          notifications.record(user, key, NotificationService.Type.DEADLINE, message);
          sent++;
        }
      }
      List<DateDue> dates =
          db.query(
              """
              SELECT p.permit_id,d.kind,d.day,p.contract_no,p.export_permit_no
              FROM v_deadline_permit p
              CROSS JOIN LATERAL (VALUES ('REPORT',p.report_due_date),('EXPIRY',p.valid_until)) d(kind,day)
              WHERE p.deleted_at IS NULL AND d.day BETWEEN ? AND ?
              ORDER BY d.day,p.permit_id,d.kind
              """,
              (rs, n) ->
                  new DateDue(
                      rs.getLong(1),
                      rs.getString(2),
                      rs.getDate(3).toLocalDate(),
                      rs.getString(4),
                      rs.getString(5)),
              Date.valueOf(today),
              Date.valueOf(today.plusDays(DeadlineStatus.SOON_DAYS)));
      for (DateDue d : dates) {
        var stage = DeadlineStatus.stage(d.date(), null, today);
        if (stage == null || stage == DeadlineStatus.Stage.OVERDUE) continue;
        String key =
            "deadline-"
                + d.kind().toLowerCase()
                + ":"
                + stage.name().toLowerCase()
                + ":"
                + d.permitId()
                + ":"
                + d.date();
        String message = message(d, today);
        for (String user : users) {
          notifications.record(user, key, NotificationService.Type.DEADLINE, message);
          sent++;
        }
      }
      log.info(
          "Deadline reminders checked: {} open records and {} report / expiry dates within {} days",
          items.size(),
          dates.size(),
          DeadlineStatus.SOON_DAYS);
      return sent;
    } catch (Exception e) {
      log.error("Deadline reminder check failed", e);
      return 0;
    }
  }

  static String message(Due d, DeadlineStatus.Stage stage, LocalDate today) {
    String who = "契約 " + blank(d.contractNo()) + "（輸出許可番号 " + blank(d.permitNo()) + "）";
    String future =
        d.completed() == null
            ? ""
            : "完了日が未来の日付（" + d.completed() + "）のため、未完了として扱っています。";
    if (stage == DeadlineStatus.Stage.OVERDUE)
      return "【期限超過】" + who + "：" + d.year() + "年目の記録期限 " + d.due() + " を過ぎています。"
          + (future.isEmpty() ? "完了日が記録されていません。" : future);
    long days = ChronoUnit.DAYS.between(today, d.due());
    return "【期限まで" + days + "日】" + who + "：" + d.year() + "年目の記録期限は " + d.due() + " です（記録上の期限）。" + future;
  }

  static String message(DateDue d, LocalDate today) {
    String who = "契約 " + blank(d.contractNo()) + "（輸出許可番号 " + blank(d.permitNo()) + "）";
    boolean report = d.kind().equals("REPORT");
    String name = report ? "報告提出期限" : "有効期限";
    long days = ChronoUnit.DAYS.between(today, d.date());
    return (days == 0 ? "【本日が" + name + "】" : "【" + name + "まで" + days + "日】")
        + who
        + "："
        + (report ? "設置完了報告の提出期限は " : "輸出許可の有効期限は ")
        + d.date()
        + " です（記録上の日付）。";
  }

  private static String blank(String value) {
    return value == null || value.isBlank() ? "—" : value.strip();
  }
}
