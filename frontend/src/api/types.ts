/**
 * Shapes of the backend API responses, limited to the fields the screens use. List rows are database
 * rows (snake_case columns); other columns stay reachable through the index signature as `unknown`.
 */
import type { DeadlineStatus } from '../deadlineStatus';
import type { InvoiceSummary } from '../components/InvoiceResultSummary.vue';

/** One database row as the API returns it. */
export type DataRow = Record<string, unknown>;
type Text = string | null;
type Num = number | string | null;

export interface Paged<T> {
  rows: T[];
  total: number;
}

// ---- Search results (インボイス / パッキングリスト) ----
export interface ExportRow extends DataRow {
  kind: string;
  record_id: number;
  contract_no?: Text;
  source_batch_id?: Num;
  quantity?: Num;
  quantity_unit?: Text;
  currency_code?: Text;
}
export interface ExportSearch extends Paged<ExportRow> {
  summaries?: InvoiceSummary[];
}

// ---- 5年間監視 ----
/** One year inside a list row's years_json. */
export interface DeadlineYearSummary {
  year: number;
  due?: Text;
  planned?: Text;
  completed?: Text;
  text?: Text;
  manualPlanned?: Text;
  manualCompleted?: Text;
  manualStatus?: Text;
}
export interface DeadlineRow extends DataRow {
  permit_id: number;
  contract_no?: Text;
  deadline_status?: DeadlineStatus | null;
  next_due_date?: Text;
  next_due_year?: number | null;
  days_left?: number | null;
  /** JSON text of DeadlineYearSummary[]. */
  years_json?: string | DeadlineYearSummary[] | null;
}
export interface DeadlineYear {
  year_no: number;
  source_due_date: Text;
  source_planned_date: Text;
  source_completed_date: Text;
  source_text: Text;
  manual_planned_date: Text;
  manual_completed_date: Text;
  manual_status: Text;
  manual_notes: Text;
  due_edited?: boolean;
  planned_edited?: boolean;
  completed_edited?: boolean;
}
export interface DeadlineSourceData {
  sourceRow?: number;
  endRow?: number;
  warnings?: unknown[];
  registrationMethod?: string;
  [key: string]: unknown;
}
export interface DeadlineRecord extends DataRow {
  permit_id: number;
  version: number;
  contract_no?: Text;
  deleted_at?: Text;
  source_data?: DeadlineSourceData | null;
}
export interface ImportFile {
  import_id: number;
  file_name: string;
  created_at: string;
}
export interface DeadlineDetail {
  today: string;
  soonDays?: number;
  record: DeadlineRecord;
  canEdit: boolean;
  years: DeadlineYear[];
  attachments: ImportFile[];
}

// ---- Imports ----
/** Fields shared by every import preview. */
export interface ImportPreview {
  fileName: string;
  fileHash: string;
  sheetName?: string;
  headerRow?: number;
  headers?: Record<string, unknown>;
  validationToken?: string;
  rowCount?: number;
  recordCount?: number;
  contractCount?: number;
  reviewRows?: number;
  errorCount: number;
  canImport?: boolean;
  /** Earlier imports of the same file or content (workbooks: batch_id, deadlines: import_id). */
  duplicates?: { batch_id?: number; import_id?: number; file_name: string }[];
}
/** How one contract of a packing / invoice workbook compares with the saved rows. */
export type ContractStatus = 'NEW' | 'SAME' | 'CHANGED' | 'EDITED' | 'MANUAL';
export type ContractAction = 'ADD' | 'REPLACE' | 'SKIP';
export interface ContractPlan {
  contractNo: string;
  status: ContractStatus;
  fileRows: number;
  savedRows: number;
  savedBatches: number[];
  editedRows: number;
  deletedRows: number;
  /** Records entered by hand for the contract: never compared; replaced only for MANUAL. */
  manualRows: number;
  /** Rows of the contract deleted permanently (no default choice then). */
  purgedRows?: number;
  /**
   * Contract numbers written slightly differently (no default choice then): records entered by hand,
   * imported rows, or another contract of the same file.
   */
  nearContracts?: { contractNo: string; records: number; kind: 'MANUAL' | 'IMPORTED' | 'FILE' }[];
  unchangedRows: number;
  addedCount: number;
  removedCount: number;
  canReplace: boolean;
  /** Some file rows are not saved yet (adding saves only those). */
  canAdd: boolean;
  /** The choice made when none is given; null = a person must choose. */
  defaultAction: ContractAction | null;
  /** CHANGED / EDITED / MANUAL only, at most 50 each. */
  addedRows?: SourceRow[];
  removedRows?: SourceRow[];
  manualRecords?: DataRow[];
}
export interface ImportSaved {
  batchId: number;
  rowCount: number;
  contractCount: number;
  reviewRows: number;
  added?: number;
  replaced?: number;
  skipped?: number;
  /** Records entered by hand that a replacement deleted (restorable). */
  manualReplaced?: number;
}
/** A spreadsheet row of a packing / invoice workbook (preview and saved source rows). */
export interface SourceRow {
  sourceRow: number;
  /** Saved rows (import history): the review reasons were marked as checked by this person. */
  reviewConfirmedAt?: string | null;
  reviewConfirmedBy?: string | null;
  warnings?: string[];
  errors?: string[];
  rawCells?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}
export interface WorkbookPreview extends ImportPreview {
  rows: SourceRow[];
  /** One entry per contract of the file, in file order. */
  contracts?: ContractPlan[];
  stateToken?: string;
}
export interface WorkbookBatch extends DataRow {
  batch_id: number;
  file_name: string;
  row_count?: number;
  contract_count?: number;
  /** Rows of this import replaced by a later import. */
  superseded_rows?: number;
  /** Set when an administrator cancelled the import (its rows are deleted). */
  cancelled_at?: string | null;
}
/** DeadlineParser.Entry as JSON. */
export interface DeadlineEntry {
  sourceRow: number;
  endRow: number;
  contractNo: string;
  permitDate?: Text;
  validUntil?: Text;
  reportDueDate?: Text;
  years: { year: number; dueDate: Text; plannedDate: Text; completedDate: Text; rawText: Text }[];
  warnings: string[];
  errors: string[];
  rawCells?: Record<string, unknown>;
  formulas?: Record<string, string>;
  merges?: string[];
  cellEvidence?: Record<string, { value?: unknown; numberFormat?: unknown }>;
  [key: string]: unknown;
}
/** A saved record of the same contract number whose identifying fields differ from the Excel row. */
export interface SimilarPermit {
  permitId: number;
  version: number;
  contractNo: string;
  productName: string | null;
  modelNo: string | null;
  exportPermitNo: string | null;
  servicePermitNo: string | null;
  edited: boolean;
  manual: boolean;
}
export interface DeadlinePreviewRow {
  data: DeadlineEntry;
  existingId: number | null;
  version: number;
  invalid: boolean;
  conflict: boolean;
  /** EXISTING: saved and unchanged; CHANGED: saved, the file changes its source values. */
  status?: 'NEW' | 'EXISTING' | 'CHANGED' | 'SIMILAR' | 'ERROR';
  similar?: SimilarPermit[];
  /** The saved record with the same identifying fields is deleted / was registered on screen. */
  existingDeleted?: boolean;
  existingManual?: boolean;
  /** CHANGED: what the file changes. */
  changes?: { field: string; before: string; after: string }[];
  /** ADD / UPDATE / SKIP, or UPDATE:<permitId> for a similar record; null = still to decide. */
  action: string | null;
}
export interface DeadlinePreview extends ImportPreview {
  previewToken: string;
  alreadyImported: boolean;
  /** Rows of a saved contract whose identifying fields differ: a decision is required. */
  similarCount?: number;
  /** Saved records whose source values the file changes. */
  changedCount?: number;
  rows: DeadlinePreviewRow[];
}
/** A repeated submission returns only the counts of the earlier import (duplicate: true). */
export interface DeadlineImportResult extends Partial<ImportSaved> {
  importId: number;
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  duplicate: boolean;
}
export interface DeadlineImport extends DataRow {
  import_id: number;
  file_name: string;
}
export interface DeadlineImportRow extends DataRow {
  source_row: number;
  permit_id: number | null;
  action: string;
  source_data: string;
}

// ---- Users ----
export interface UserRow {
  userId: string;
  userName: string;
  email: string | null;
  roleCode: string;
  enabled: boolean;
  importAllowed: boolean;
  locked?: boolean;
  lastLoginAt?: string | null;
  mustChangePassword?: boolean;
  version: number;
}
export interface UserAuditRow extends DataRow {
  action: string;
  changed_at: string;
  before_values?: unknown;
  after_values?: unknown;
}

// ---- Deleted records, edits ----
export interface DeletedRow extends DataRow {
  kind: string;
  id: number;
  version: number;
  contract_no?: Text;
  deleted_at?: Text;
  /** The import that replaced this record entered by hand. */
  replaced_by_import?: number | null;
}
export interface PurgeRow extends DataRow {
  kind: string;
  record_id: number;
  contract_no?: Text;
}
export interface RecordEvent extends DataRow {
  action: string;
  changed_at: string;
}

// ---- Editing ----
/** An editable field of a record (BusinessRecordController.Field). */
export interface RecordField {
  key: string;
  label: string;
  numeric: boolean;
  required: boolean;
  allowZero: boolean;
  maxLength: number;
  date: boolean;
}
/** GET /business-records/{kind}/{id}: the current values and how to edit them. */
export interface RecordMeta {
  version: number;
  deleted: boolean;
  /** The import that replaced this record entered by hand (restoring it counts the goods twice). */
  replacedByImport?: number | null;
  fields: Record<string, string | null>;
  schema: RecordField[];
  sourceRow?: number | null;
  fileName?: string | null;
  currency?: string | null;
}
export interface Registration extends DataRow {
  id: number;
  version: number;
  canEdit?: boolean;
}
/** Response of a create / update: the saved record's id. */
export interface Saved {
  id: number;
}
