-- Successful backups, recorded by scripts/lab.ps1, so the application can warn administrators when the
-- daily backup has not succeeded (task failed, PC off, Docker stopped).
CREATE TABLE t_backup_run (
  backup_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  folder TEXT NOT NULL,
  database_bytes BIGINT
);

-- System notices (backup warnings) in the notification centre.
ALTER TABLE t_notification DROP CONSTRAINT t_notification_event_type_check;
ALTER TABLE t_notification ADD CONSTRAINT t_notification_event_type_check
  CHECK (event_type IN ('FILE_UPLOAD','DATA_IMPORT','DATA_UPDATE','DATA_DELETE','OPERATION_FAILED','DEADLINE','SYSTEM'));

-- Users change their own password. Accounts created or reset by an administrator must change it at
-- the next sign-in; existing accounts are not affected.
ALTER TABLE m_user ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE t_user_management_audit DROP CONSTRAINT t_user_management_audit_action_check;
ALTER TABLE t_user_management_audit ADD CONSTRAINT t_user_management_audit_action_check
  CHECK (action IN ('CREATE','UPDATE','PASSWORD_RESET','PASSWORD_CHANGE'));
