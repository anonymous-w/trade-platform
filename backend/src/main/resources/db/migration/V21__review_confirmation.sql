-- An imported row flagged for review (needs_review) can be marked as checked by a person, and
-- unmarked again. The flag itself and the reasons stay as imported; the change history keeps
-- each marking (action REVIEW).
ALTER TABLE t_packing_source_row
  ADD COLUMN review_confirmed_at TIMESTAMPTZ,
  ADD COLUMN review_confirmed_by VARCHAR(50);
ALTER TABLE t_invoice_source_row
  ADD COLUMN review_confirmed_at TIMESTAMPTZ,
  ADD COLUMN review_confirmed_by VARCHAR(50);
ALTER TABLE t_business_record_audit DROP CONSTRAINT business_audit_action;
ALTER TABLE t_business_record_audit ADD CONSTRAINT business_audit_action
  CHECK (action IN ('UPDATE','DELETE','RESTORE','PURGE','REVIEW'));
