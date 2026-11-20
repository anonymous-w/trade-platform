-- Add explicit manual origin without fabricating an Excel batch, filename or row number.
ALTER TABLE t_invoice_source_row ALTER COLUMN batch_id DROP NOT NULL, ALTER COLUMN source_row DROP NOT NULL;
ALTER TABLE t_invoice_source_row ADD COLUMN registration_by VARCHAR(50) REFERENCES m_user(user_id), ADD COLUMN registered_at TIMESTAMPTZ;
ALTER TABLE t_invoice_source_row ADD CONSTRAINT ck_invoice_origin CHECK (
 (batch_id IS NOT NULL AND source_row IS NOT NULL AND registration_by IS NULL AND registered_at IS NULL)
 OR (batch_id IS NULL AND source_row IS NULL AND registration_by IS NOT NULL AND registered_at IS NOT NULL));
COMMENT ON TABLE t_invoice_source_row IS 'Invoice workbook source or explicitly identified manual registration; excluded from confirmed export totals';
CREATE OR REPLACE VIEW v_invoice_source_row AS SELECT r.source_id,
 r.batch_id,
 r.source_row,
 CASE WHEN overrides ? 'contractNo' THEN (overrides->>'contractNo') ELSE r.contract_no END AS contract_no,
 CASE WHEN overrides ? 'sequenceNo' THEN (overrides->>'sequenceNo') ELSE r.sequence_no END AS sequence_no,
 CASE WHEN overrides ? 'goods' THEN (overrides->>'goods') ELSE r.goods END AS goods,
 CASE WHEN overrides ? 'modelNo' THEN (overrides->>'modelNo') ELSE r.model_no END AS model_no,
 CASE WHEN overrides ? 'maker' THEN (overrides->>'maker') ELSE r.maker END AS maker,
 CASE WHEN overrides ? 'manufacturingDate' THEN (overrides->>'manufacturingDate') ELSE r.manufacturing_date END AS manufacturing_date,
 CASE WHEN overrides ? 'quantity' THEN (overrides->>'quantity')::numeric ELSE r.quantity END AS quantity,
 CASE WHEN overrides ? 'quantityUnit' THEN (overrides->>'quantityUnit') ELSE r.quantity_unit END AS quantity_unit,
 CASE WHEN overrides ? 'unitPrice' THEN (overrides->>'unitPrice')::numeric ELSE r.unit_price END AS unit_price,
 CASE WHEN overrides ? 'total' THEN (overrides->>'total')::numeric ELSE r.line_amount END AS line_amount,
 CASE WHEN overrides ? 'contractTotal' THEN (overrides->>'contractTotal')::numeric ELSE r.contract_total END AS contract_total,
 CASE WHEN overrides ? 'contractParty' THEN (overrides->>'contractParty') ELSE r.contract_party END AS contract_party,
 CASE WHEN overrides ? 'currencyCode' THEN (overrides->>'currencyCode') ELSE r.currency_code END AS currency_code,
 r.needs_review,
 r.data AS original_data,
 r.data || r.overrides AS data,
 r.overrides,
 r.version,
 r.deleted_at,
 r.deleted_by,
 r.updated_at,
 r.updated_by, r.registration_by, r.registered_at FROM t_invoice_source_row r;
