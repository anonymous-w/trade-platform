-- Only the explicit administrator purge endpoint can remove selected deleted records.
-- Source workbooks/import batches are retained. Previous audit snapshots and IDs remain.
ALTER TABLE t_business_record_audit ADD COLUMN purged_at TIMESTAMPTZ;
ALTER TABLE t_business_record_audit DROP CONSTRAINT t_business_record_audit_action_check,
 DROP CONSTRAINT t_business_record_audit_check, DROP CONSTRAINT t_business_record_audit_check1;
ALTER TABLE t_business_record_audit ADD CONSTRAINT business_audit_action CHECK(action IN ('UPDATE','DELETE','RESTORE','PURGE'));
ALTER TABLE t_business_record_audit ADD CONSTRAINT business_audit_live_or_purged CHECK(
 (purged_at IS NOT NULL AND num_nonnulls(packing_source_id,invoice_source_id,registration_id,deadline_permit_id)=0)
 OR (purged_at IS NULL AND num_nonnulls(packing_source_id,invoice_source_id,registration_id,deadline_permit_id)=1 AND (
  (record_kind='source' AND packing_source_id=record_id) OR
  (record_kind='invoice-source' AND invoice_source_id=record_id) OR
  (record_kind='registration' AND registration_id=record_id) OR
  (record_kind='deadline' AND deadline_permit_id=record_id))));
ALTER TABLE t_business_record_audit ADD CONSTRAINT business_audit_purge_mark CHECK(action<>'PURGE' OR purged_at IS NOT NULL);
CREATE INDEX ix_business_audit_purge ON t_business_record_audit(changed_at DESC,audit_id DESC) WHERE action='PURGE';
ALTER TABLE t_deadline_import_row ADD COLUMN purged_permit_id BIGINT,
 ADD CONSTRAINT deadline_import_purged_reference CHECK(purged_permit_id IS NULL OR (purged_permit_id>0 AND permit_id IS NULL));
