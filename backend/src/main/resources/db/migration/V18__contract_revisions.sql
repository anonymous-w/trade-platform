-- Contract-level revisions of packing / invoice workbooks. When a newer workbook replaces a contract,
-- the earlier rows stay in the archive unchanged (never deleted): they are hidden from searches,
-- totals and related records and point to the import that replaced them.
ALTER TABLE t_packing_source_row
  ADD COLUMN superseded_at TIMESTAMPTZ,
  ADD COLUMN superseded_by_batch BIGINT REFERENCES t_packing_import_batch(batch_id),
  ADD CONSTRAINT ck_packing_superseded CHECK ((superseded_at IS NULL) = (superseded_by_batch IS NULL));
ALTER TABLE t_invoice_source_row
  ADD COLUMN superseded_at TIMESTAMPTZ,
  ADD COLUMN superseded_by_batch BIGINT REFERENCES t_invoice_import_batch(batch_id),
  ADD CONSTRAINT ck_invoice_superseded CHECK ((superseded_at IS NULL) = (superseded_by_batch IS NULL)
    AND (superseded_at IS NULL OR batch_id IS NOT NULL));
CREATE INDEX ix_packing_source_current ON t_packing_source_row(contract_no) WHERE superseded_at IS NULL;
CREATE INDEX ix_invoice_source_current ON t_invoice_source_row(contract_no) WHERE superseded_at IS NULL;

-- What each import did per contract ({"<contract>": {"status": ..., "action": ...}}) and the size of the
-- whole file; row_count / contract_count / review_rows now describe the rows actually saved.
ALTER TABLE t_packing_import_batch ADD COLUMN contract_actions JSONB, ADD COLUMN file_row_count INTEGER;
ALTER TABLE t_invoice_import_batch ADD COLUMN contract_actions JSONB, ADD COLUMN file_row_count INTEGER;

CREATE OR REPLACE VIEW v_packing_source_row AS SELECT r.source_id,
 r.batch_id,
 r.source_row,
 CASE WHEN overrides ? 'contractNo' THEN (overrides->>'contractNo') ELSE r.contract_no END AS contract_no,
 CASE WHEN overrides ? 'equipmentName' THEN (overrides->>'equipmentName') ELSE r.equipment_name END AS equipment_name,
 CASE WHEN overrides ? 'modelNo' THEN (overrides->>'modelNo') ELSE r.model_no END AS model_no,
 CASE WHEN overrides ? 'partName' THEN (overrides->>'partName') ELSE r.part_name END AS part_name,
 r.needs_review,
 r.data AS original_data,
 r.data || r.overrides AS data,
 r.overrides,
 r.version,
 r.deleted_at,
 r.deleted_by,
 r.updated_at,
 r.updated_by, r.superseded_at, r.superseded_by_batch FROM t_packing_source_row r;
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
 r.updated_by, r.registration_by, r.registered_at, r.superseded_at, r.superseded_by_batch FROM t_invoice_source_row r;
