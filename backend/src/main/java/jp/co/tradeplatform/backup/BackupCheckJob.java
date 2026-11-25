package jp.co.tradeplatform.backup;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.List;
import jp.co.tradeplatform.deadline.DeadlineStatus;
import jp.co.tradeplatform.notification.NotificationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Warns administrators in the notification centre when no backup has succeeded for more than a day.
 * scripts/lab.ps1 records each successful daily backup (12:30) in t_backup_run; this check runs an
 * hour later, so a failed task, a PC that was off or a stopped Docker all show up. One notice per
 * administrator per day. Enabled only where the daily backup runs (BACKUP_CHECK_ENABLED).
 */
@Component
public class BackupCheckJob {
  static final Duration ALLOWED_GAP = Duration.ofHours(26);
  private static final Logger log = LoggerFactory.getLogger(BackupCheckJob.class);
  private static final DateTimeFormatter BUSINESS_TIME =
      DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm").withZone(DeadlineStatus.BUSINESS_ZONE);
  private final JdbcTemplate db;
  private final NotificationService notifications;
  private final boolean enabled;

  public BackupCheckJob(
      JdbcTemplate db,
      NotificationService notifications,
      @Value("${app.backup-check:false}") boolean enabled) {
    this.db = db;
    this.notifications = notifications;
    this.enabled = enabled;
  }

  @Scheduled(cron = "0 30 13 * * *", zone = "Asia/Tokyo")
  public void daily() {
    if (enabled) check(Instant.now());
  }

  /** Returns the number of notices sent (0 when a recent backup exists). */
  public int check(Instant now) {
    try {
      Timestamp last =
          db.queryForObject("SELECT max(finished_at) FROM t_backup_run", Timestamp.class);
      if (last != null && Duration.between(last.toInstant(), now).compareTo(ALLOWED_GAP) < 0)
        return 0;
      String message =
          last == null
              ? "自動バックアップの成功記録がありません。サーバー用パソコンのバックアップ（backup.log）を確認してください。"
              : "自動バックアップが "
                  + BUSINESS_TIME.format(last.toInstant())
                  + " 以降成功していません。サーバー用パソコンの電源・Docker・バックアップ（backup.log）を確認してください。";
      String key = "backup-stale:" + now.atZone(DeadlineStatus.BUSINESS_ZONE).toLocalDate();
      List<String> admins =
          db.queryForList(
              "SELECT user_id FROM m_user WHERE enabled_flg AND role_code='ADMIN' ORDER BY user_id",
              String.class);
      for (String admin : admins)
        notifications.record(admin, key, NotificationService.Type.SYSTEM, message);
      log.warn("No successful backup since {}; notified {} administrators", last, admins.size());
      return admins.size();
    } catch (Exception e) {
      log.error("Backup check failed", e);
      return 0;
    }
  }
}
