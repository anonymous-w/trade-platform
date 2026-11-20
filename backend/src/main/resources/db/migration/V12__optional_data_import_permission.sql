-- Administrators retain access; existing ordinary accounts require an explicit grant.
ALTER TABLE m_user ADD COLUMN import_allowed boolean NOT NULL DEFAULT false;
