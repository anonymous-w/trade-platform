-- Notification keys already delivered, kept after the notification itself is deleted, so a daily
-- check (deadline reminders, backup warnings) does not deliver the same notice again.
CREATE TABLE t_notification_sent (
  recipient_id VARCHAR(50) NOT NULL REFERENCES m_user(user_id) ON DELETE CASCADE,
  event_key VARCHAR(200) NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(recipient_id,event_key)
);
INSERT INTO t_notification_sent(recipient_id,event_key,sent_at)
SELECT recipient_id,event_key,created_at FROM t_notification;
