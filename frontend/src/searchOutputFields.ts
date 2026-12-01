import { packingFields, invoiceFields } from './exportResultFields';
import type { OutputField } from './searchOutput';
import { cleanYearText, daysText, deadlineLabel, nextDueText, deadlineYears, futureMark } from './deadlineStatus';
import type { DeadlineRow } from './api/types';
export const fields = (items: [string, string][]): OutputField[] => items.map(([key, label]) => ({ key, label }));
export const packingOutput = packingFields.filter(field => field.key !== 'sequence_no');
export const invoiceOutput = [
  ...invoiceFields.filter(field => field.key !== 'sequence_no'),
  { key: 'currency_code', label: '通貨' }
];
export function annualText(row: DeadlineRow, year: number) {
  const item = deadlineYears(row).find(entry => Number(entry.year) === year);
  if (!item) return '';
  return [
    cleanYearText(item.text),
    item.due && '期限：' + item.due,
    item.planned && '予定：' + item.planned,
    item.completed && '完了：' + item.completed + futureMark(item.completed),
    item.manualPlanned && '手動予定：' + item.manualPlanned,
    item.manualCompleted && '手動完了：' + item.manualCompleted + futureMark(item.manualCompleted),
    item.manualStatus && '手動状態：' + item.manualStatus
  ]
    .filter(Boolean)
    .join('\n');
}
export const monitoringOutput: OutputField[] = [
  { key: 'deadline_status', label: '状態', value: (row: DeadlineRow) => deadlineLabel(row.deadline_status) },
  {
    key: 'next_due_date',
    label: '次の期限',
    value: (row: DeadlineRow) => (row.next_due_date ? `${nextDueText(row)} ${daysText(row.days_left)}` : '')
  },
  ...fields([
    ['contract_no', '契約番号'],
    ['export_no', '輸出管理番号'],
    ['export_permit_no', '輸出許可番号'],
    ['service_permit_no', '役務許可番号'],
    ['product_name', '商品名'],
    ['model_no', '型番'],
    ['manufacturer', 'メーカー'],
    ['permit_date', '許可日'],
    ['valid_until', '有効期限'],
    ['installation_date', '設置日'],
    ['report_due_date', '報告提出期限'],
    ['bl_date', '貨物B/L日付']
  ]),
  ...[1, 2, 3, 4, 5].map(year => ({
    key: 'year' + year,
    label: year + '年目',
    value: (row: DeadlineRow) => annualText(row, year)
  })),
  ...fields([
    ['person_in_charge', '担当者'],
    ['responsible_person', '責任者']
  ]),
  { key: 'conditions_text', label: '条件内容', printNote: true }
];
