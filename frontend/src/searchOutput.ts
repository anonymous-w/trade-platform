import type { InjectionKey } from 'vue';
import type { TableInstance } from 'element-plus';
export interface OutputField {
  key: string;
  label: string;
  value?: (row: any) => unknown;
  /** Long text: printed as numbered notes below the table instead of as a column (CSV keeps the column). */
  printNote?: boolean;
}
export interface OutputSelection {
  setTable: (table: TableInstance | null) => void;
  onSelect: (selection: any[], row: any) => void;
  onSelectAll: (selection: any[]) => void;
  onRowClick: (row: any, column: any, event: MouseEvent) => void;
  rowClass: (context: { row: any }) => string;
  rowKey: (row: any) => string;
  /** Card lists (phones) share the same selection as the tables. */
  isSelected: (row: any) => boolean;
  toggle: (row: any) => void;
}
export const outputSelectionKey: InjectionKey<OutputSelection> = Symbol('search-output-selection');
export function csvCell(value: unknown) {
  let text = value == null || value === '' ? '—' : String(value);
  if (/^[\s]*[=+@\-]/.test(text) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export const numberField: OutputField = { key: '__no', label: 'No.' };
export function outputCsv(rows: any[], fields: OutputField[]) {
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
