-- Existing users, passwords, enabled states and role boundaries are retained.
ALTER TABLE m_user ADD COLUMN version BIGINT NOT NULL DEFAULT 1 CHECK(version>0),
 ADD COLUMN auth_version BIGINT NOT NULL DEFAULT 1 CHECK(auth_version>0);
CREATE TABLE t_user_management_audit (
 audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 target_user_id VARCHAR(50) NOT NULL REFERENCES m_user(user_id),
 action TEXT NOT NULL CHECK(action IN ('CREATE','UPDATE','PASSWORD_RESET')),
 before_values JSONB NOT NULL, after_values JSONB NOT NULL,
 changed_by VARCHAR(50) NOT NULL REFERENCES m_user(user_id),
 changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE t_user_management_audit IS 'Account administration history, never contains passwords/hashes; retained by business-data cleanup.';
CREATE INDEX ix_user_management_audit_target ON t_user_management_audit(target_user_id,audit_id DESC);
