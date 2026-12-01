-- Fixes from the logic review of 2026-11-30.

-- 1. Manual packing registrations: several items per contract, also for contracts with an imported packing
--    list (missing items). A duplicate is the same contract + equipment + model + part (checked by the API).
ALTER TABLE t_export_registration DROP CONSTRAINT t_export_registration_contract_no_key;
CREATE INDEX ix_export_registration_contract ON t_export_registration(contract_no);

-- 2. An administrator can cancel a whole packing / invoice import (its rows become deleted, restorable).
--    The file / content hashes only point to earlier imports of the same file (shown in the preview): the
--    per-contract comparison already skips what is saved, so the same file can be imported again, e.g. for a
--    contract skipped the first time or after a cancelled import.
ALTER TABLE t_packing_import_batch
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN cancelled_by VARCHAR(50) REFERENCES m_user(user_id),
  ADD CONSTRAINT ck_packing_batch_cancelled CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)),
  DROP CONSTRAINT t_packing_import_batch_file_sha256_key,
  DROP CONSTRAINT t_packing_import_batch_content_sha256_key;
CREATE INDEX ix_packing_batch_file ON t_packing_import_batch(file_sha256);
CREATE INDEX ix_packing_batch_content ON t_packing_import_batch(content_sha256);
ALTER TABLE t_invoice_import_batch
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN cancelled_by VARCHAR(50) REFERENCES m_user(user_id),
  ADD CONSTRAINT ck_invoice_batch_cancelled CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)),
  DROP CONSTRAINT t_invoice_import_batch_file_sha256_key,
  DROP CONSTRAINT t_invoice_import_batch_content_sha256_key;
CREATE INDEX ix_invoice_batch_file ON t_invoice_import_batch(file_sha256);
CREATE INDEX ix_invoice_batch_content ON t_invoice_import_batch(content_sha256);

--    Records entered by hand for a contract before its workbook arrived can be replaced by the import
--    (they become deleted, restorable). Cancelling that import shows them again.
ALTER TABLE t_export_registration
  ADD COLUMN deleted_by_import BIGINT REFERENCES t_packing_import_batch(batch_id),
  ADD CONSTRAINT ck_registration_deleted_by_import CHECK (deleted_by_import IS NULL OR deleted_at IS NOT NULL);
ALTER TABLE t_invoice_source_row
  ADD COLUMN deleted_by_import BIGINT REFERENCES t_invoice_import_batch(batch_id),
  ADD CONSTRAINT ck_invoice_deleted_by_import CHECK (deleted_by_import IS NULL OR (batch_id IS NULL AND deleted_at IS NOT NULL));

-- 3. Copies of the daily backup kept away from the server (VPS: pulled to the office PC). Recorded by
--    scripts/vps-remote.ps1 -Action pull, checked by BackupCheckJob when BACKUP_OFFSITE_CHECK is on.
CREATE TABLE t_backup_offsite (
  copy_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  copied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  folder TEXT NOT NULL
);

-- 4. Excel stores numbers as binary floating point. Values imported before this version kept the full
--    17-digit text (6.2054999999999998 instead of the 6.2055 Excel shows); new imports keep 15 significant
--    digits like Excel. Only imported values with 16-17 significant digits change; the original cell text
--    stays in rawCells, and values entered by hand are not touched.
CREATE FUNCTION pg_temp.noisy(t text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT t ~ '^-?[0-9]+(\.[0-9]+)?$'
     AND length(rtrim(ltrim(regexp_replace(t, '[^0-9]', '', 'g'), '0'), '0')) BETWEEN 16 AND 17 $$;
CREATE FUNCTION pg_temp.excel15(v numeric) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL OR v = 0 THEN v
              ELSE trim_scale(round(v, 14 - floor(log(abs(v)))::int)) END $$;
CREATE FUNCTION pg_temp.clean(data jsonb, keys text[]) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_object_agg(k, CASE WHEN k = ANY(keys) AND jsonb_typeof(v) = 'number' AND pg_temp.noisy(v #>> '{}')
                                  THEN to_jsonb(pg_temp.excel15((v #>> '{}')::numeric)) ELSE v END)
  FROM jsonb_each(data) e(k, v) $$;

UPDATE t_packing_source_row
   SET data = pg_temp.clean(data, ARRAY['quantity','widthMm','depthMm','heightMm','weightKg','volumeM3','freightAmount'])
 WHERE EXISTS (SELECT 1 FROM jsonb_each(data) e(k, v)
               WHERE k IN ('quantity','widthMm','depthMm','heightMm','weightKg','volumeM3','freightAmount')
                 AND jsonb_typeof(v) = 'number' AND pg_temp.noisy(v #>> '{}'));

UPDATE t_invoice_source_row
   SET data = pg_temp.clean(data, ARRAY['quantity','unitPrice','total','contractTotal']),
       quantity = CASE WHEN pg_temp.noisy(quantity::text) THEN pg_temp.excel15(quantity) ELSE quantity END,
       unit_price = CASE WHEN pg_temp.noisy(unit_price::text) THEN pg_temp.excel15(unit_price) ELSE unit_price END,
       line_amount = CASE WHEN pg_temp.noisy(line_amount::text) THEN pg_temp.excel15(line_amount) ELSE line_amount END,
       contract_total = CASE WHEN pg_temp.noisy(contract_total::text) THEN pg_temp.excel15(contract_total) ELSE contract_total END
 WHERE batch_id IS NOT NULL
   AND (pg_temp.noisy(quantity::text) OR pg_temp.noisy(unit_price::text) OR pg_temp.noisy(line_amount::text)
        OR pg_temp.noisy(contract_total::text)
        OR EXISTS (SELECT 1 FROM jsonb_each(data) e(k, v)
                   WHERE k IN ('quantity','unitPrice','total','contractTotal')
                     AND jsonb_typeof(v) = 'number' AND pg_temp.noisy(v #>> '{}')));

-- 5. Imported invoice lines whose amount is not quantity x unit price (1 yen or more apart) were saved
--    without a warning. They are marked "to check" now, like new imports, so the totals can be verified.
UPDATE t_invoice_source_row
   SET needs_review = true,
       data = jsonb_set(data, '{warnings}', COALESCE(data->'warnings', '[]'::jsonb) || to_jsonb(
         'Excel ' || source_row || '行：明細金額 ' || line_amount::text || ' が 数量×単価（'
         || trim_scale(quantity * unit_price)::text || '）と一致しません。原文を確認してください'))
 WHERE batch_id IS NOT NULL AND quantity IS NOT NULL AND unit_price IS NOT NULL AND line_amount IS NOT NULL
   AND abs(quantity * unit_price - line_amount) >= 1;
UPDATE t_invoice_import_batch b
   SET review_rows = (SELECT count(*) FROM t_invoice_source_row r WHERE r.batch_id = b.batch_id AND r.needs_review)
 WHERE review_rows <> (SELECT count(*) FROM t_invoice_source_row r WHERE r.batch_id = b.batch_id AND r.needs_review);
