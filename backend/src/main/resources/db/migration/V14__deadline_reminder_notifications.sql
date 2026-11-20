-- Deadline reminders (30 days, 7 days, overdue) are stored as ordinary per-user notifications.
ALTER TABLE t_notification DROP CONSTRAINT t_notification_event_type_check;
ALTER TABLE t_notification ADD CONSTRAINT t_notification_event_type_check
  CHECK (event_type IN ('FILE_UPLOAD','DATA_IMPORT','DATA_UPDATE','DATA_DELETE','OPERATION_FAILED','DEADLINE'));
