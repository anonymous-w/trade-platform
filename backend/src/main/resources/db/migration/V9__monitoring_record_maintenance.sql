-- Monitoring corrections are independent of original permit/year source records.
ALTER TABLE t_deadline_permit ADD COLUMN overrides JSONB NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(overrides)='object'), ADD COLUMN deleted_at TIMESTAMPTZ, ADD COLUMN deleted_by VARCHAR(50) REFERENCES m_user(user_id);
ALTER TABLE t_business_record_audit ADD COLUMN deadline_permit_id BIGINT REFERENCES t_deadline_permit(permit_id);
ALTER TABLE t_business_record_audit DROP CONSTRAINT t_business_record_audit_record_kind_check, DROP CONSTRAINT t_business_record_audit_check, DROP CONSTRAINT t_business_record_audit_check1;
ALTER TABLE t_business_record_audit ADD CHECK(record_kind IN ('source','invoice-source','registration','deadline'));
ALTER TABLE t_business_record_audit ADD CHECK(num_nonnulls(packing_source_id,invoice_source_id,registration_id,deadline_permit_id)=1);
ALTER TABLE t_business_record_audit ADD CHECK((record_kind='source' AND packing_source_id=record_id AND invoice_source_id IS NULL AND registration_id IS NULL AND deadline_permit_id IS NULL) OR (record_kind='invoice-source' AND invoice_source_id=record_id AND packing_source_id IS NULL AND registration_id IS NULL AND deadline_permit_id IS NULL) OR (record_kind='registration' AND registration_id=record_id AND packing_source_id IS NULL AND invoice_source_id IS NULL AND deadline_permit_id IS NULL) OR (record_kind='deadline' AND deadline_permit_id=record_id AND packing_source_id IS NULL AND invoice_source_id IS NULL AND registration_id IS NULL));
CREATE VIEW v_deadline_permit AS SELECT p.permit_id,
 p.equipment_id,
 p.import_key,
 CASE WHEN overrides ? 'exportPermitNo' THEN (overrides->>'exportPermitNo') ELSE p.export_permit_no END AS export_permit_no,
 CASE WHEN overrides ? 'servicePermitNo' THEN (overrides->>'servicePermitNo') ELSE p.service_permit_no END AS service_permit_no,
 CASE WHEN overrides ? 'permitDate' THEN (overrides->>'permitDate')::date ELSE p.permit_date END AS permit_date,
 CASE WHEN overrides ? 'validUntil' THEN (overrides->>'validUntil')::date ELSE p.valid_until END AS valid_until,
 CASE WHEN overrides ? 'installationDate' THEN (overrides->>'installationDate')::date ELSE p.installation_date END AS installation_date,
 CASE WHEN overrides ? 'reportDueDate' THEN (overrides->>'reportDueDate')::date ELSE p.report_due_date END AS report_due_date,
 CASE WHEN overrides ? 'blDate' THEN (overrides->>'blDate')::date ELSE p.bl_date END AS bl_date,
 CASE WHEN overrides ? 'personInCharge' THEN (overrides->>'personInCharge') ELSE p.person_in_charge END AS person_in_charge,
 CASE WHEN overrides ? 'responsiblePerson' THEN (overrides->>'responsiblePerson') ELSE p.responsible_person END AS responsible_person,
 CASE WHEN overrides ? 'conditions' THEN (overrides->>'conditions') ELSE p.conditions_text END AS conditions_text,
 p.source_data,
 p.overrides,
 p.version,
 p.created_by,
 p.updated_by,
 p.created_at,
 p.updated_at,
 p.deleted_at,
 p.deleted_by,
 CASE WHEN overrides ? 'contractNo' THEN overrides->>'contractNo' ELSE (SELECT c.contract_no FROM t_deadline_equipment e JOIN t_deadline_contract c ON c.contract_id=e.contract_id WHERE e.equipment_id=p.equipment_id) END AS contract_no,
 CASE WHEN overrides ? 'productName' THEN overrides->>'productName' ELSE (SELECT product_name FROM t_deadline_equipment WHERE equipment_id=p.equipment_id) END AS product_name,
 CASE WHEN overrides ? 'modelNo' THEN overrides->>'modelNo' ELSE (SELECT model_no FROM t_deadline_equipment WHERE equipment_id=p.equipment_id) END AS model_no
 FROM t_deadline_permit p;
CREATE VIEW v_deadline_year AS SELECT y.year_id,
 y.permit_id,
 y.year_no,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Text') THEN NULL ELSE y.source_due_date END AS source_due_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Text') THEN NULL ELSE y.source_planned_date END AS source_planned_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Text') THEN NULL ELSE y.source_completed_date END AS source_completed_date,
 CASE WHEN p.overrides ? ('year'||y.year_no::text||'Text') THEN p.overrides->>('year'||y.year_no::text||'Text') ELSE y.source_text END AS source_text,
 y.manual_planned_date,
 y.manual_completed_date,
 y.manual_status,
 y.manual_notes FROM t_deadline_year y JOIN t_deadline_permit p ON p.permit_id=y.permit_id;
