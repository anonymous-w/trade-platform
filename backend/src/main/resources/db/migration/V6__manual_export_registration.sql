-- Incomplete manual entries cannot satisfy the verified export model's customer,
-- destination and shipper requirements. Keep them separate, as with Excel archives.
-- No existing rows or constraints are changed; no source archives are rewritten.
CREATE TABLE t_export_registration (
  registration_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_no VARCHAR(50) NOT NULL UNIQUE CHECK (btrim(contract_no) <> ''),
  equipment_name VARCHAR(300) NOT NULL CHECK (btrim(equipment_name) <> ''),
  model_no VARCHAR(100), manufacturer VARCHAR(200), part_name VARCHAR(200),
  quantity NUMERIC NOT NULL CHECK (quantity > 0 AND quantity <= 999999999999.999999 AND scale(quantity) <= 6),
  width_mm NUMERIC CHECK (width_mm > 0 AND width_mm <= 999999999999.999999 AND scale(width_mm) <= 6),
  depth_mm NUMERIC CHECK (depth_mm > 0 AND depth_mm <= 999999999999.999999 AND scale(depth_mm) <= 6),
  height_mm NUMERIC CHECK (height_mm > 0 AND height_mm <= 999999999999.999999 AND scale(height_mm) <= 6),
  weight_kg NUMERIC CHECK (weight_kg > 0 AND weight_kg <= 999999999999.999999 AND scale(weight_kg) <= 6),
  volume_m3 NUMERIC CHECK (volume_m3 > 0 AND volume_m3 <= 999999999999.999999 AND scale(volume_m3) <= 6),
  container_text VARCHAR(200), departure_port VARCHAR(200), destination_port VARCHAR(200),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by VARCHAR(50) NOT NULL REFERENCES m_user(user_id),
  updated_by VARCHAR(50) NOT NULL REFERENCES m_user(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE t_export_registration IS 'Manually entered, unverified export information; excluded from formal exports, invoices and confirmed container totals';
