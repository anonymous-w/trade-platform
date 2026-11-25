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
  /** Workbooks: contract numbers that already exist with other content. */
  overlapContracts?: string[];
}
export interface ImportSaved {
  batchId: number;
  rowCount: number;
  contractCount: number;
  reviewRows: number;
}
/** A spreadsheet row of a packing / invoice workbook (preview and saved source rows). */
export interface SourceRow {
  sourceRow: number;
  warnings?: string[];
  errors?: string[];
  rawCells?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}
export interface WorkbookPreview extends ImportPreview {
  rows: SourceRow[];
}
export interface WorkbookBatch extends DataRow {
  batch_id: number;
  file_name: string;
  row_count?: number;
  contract_count?: number;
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
export interface DeadlinePreviewRow {
  data: DeadlineEntry;
  existingId: number | null;
  version: number;
  invalid: boolean;
  conflict: boolean;
  action: 'ADD' | 'SKIP';
}
export interface DeadlinePreview extends ImportPreview {
  previewToken: string;
  alreadyImported: boolean;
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
