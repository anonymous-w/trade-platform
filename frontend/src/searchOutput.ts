import type { InjectionKey } from 'vue';
import type { TableInstance } from 'element-plus';
import type { DataRow } from './api/types';
export interface OutputField {
  key: string;
  label: string;
  // Method syntax: a field written for a specific row type (e.g. DeadlineRow) still fits a DataRow list.
  value?(row: DataRow): unknown;
  /** Long text: printed as numbered notes below the table instead of as a column (CSV keeps the column). */
  printNote?: boolean;
}
export interface OutputSelection {
  setTable: (table: TableInstance | null) => void;
  onSelect: (selection: DataRow[], row: DataRow) => void;
  onSelectAll: (selection: DataRow[]) => void;
  onRowClick: (row: DataRow, column: TableColumn | undefined, event: MouseEvent) => void;
  rowClass: (context: { row: DataRow }) => string;
  rowKey: (row: DataRow) => string;
  /** Card lists (phones) share the same selection as the tables. */
  isSelected: (row: DataRow) => boolean;
  toggle: (row: DataRow) => void;
}
/** The parts of an Element Plus table column that row clicks look at. */
export interface TableColumn {
  type?: string;
  label?: string;
}
export const outputSelectionKey: InjectionKey<OutputSelection> = Symbol('search-output-selection');
// An empty value stays an empty cell, so number columns can be summed and filtered in Excel
// (the print view shows "—").
export function csvCell(value: unknown) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+@\-]/.test(text) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export const numberField: OutputField = { key: '__no', label: 'No.' };
export function outputCsv(rows: DataRow[], fields: OutputField[]) {
  return (
    '\uFEFF' +
    [numberField, ...fields].map(field => csvCell(field.label)).join(',') +
    '\r\n' +
    rows
      .map((row, index) =>
        [csvCell(index + 1), ...fields.map(field => csvCell(field.value ? field.value(row) : row[field.key]))].join(',')
      )
      .join('\r\n') +
    '\r\n'
  );
}
