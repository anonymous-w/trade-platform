import { packingFields, invoiceFields } from './exportResultFields';
import type { OutputField } from './searchOutput';
export const fields = (items: [string, string][]): OutputField[] => items.map(([key, label]) => ({ key, label }));
export const packingOutput = packingFields.filter(field => field.key !== 'sequence_no');
export const invoiceOutput = [
  ...invoiceFields.filter(field => field.key !== 'sequence_no'),
  { key: 'currency_code', label: '通貨' }
];
export function annualText(row: any, year: number) {
  const value = typeof row.years_json === 'string' ? JSON.parse(row.years_json || '[]') : row.years_json || [];
  const item = value.find((entry: any) => Number(entry.year) === year);
  if (!item) return '';
  return [
    item.text,
    item.due && '期限：' + item.due,
    item.planned && '予定：' + item.planned,
    item.completed && '完了：' + item.completed,
    item.manualPlanned && '手動予定：' + item.manualPlanned,
    item.manualCompleted && '手動完了：' + item.manualCompleted,
    item.manualStatus && '手動状態：' + item.manualStatus
  ]
    .filter(Boolean)
    .join('\n');
}
export const monitoringOutput: OutputField[] = [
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
    label: year + '年目（原記録）',
    value: (row: any) => annualText(row, year)
  })),
  ...fields([
    ['person_in_charge', '担当者'],
    ['responsible_person', '責任者'],
    ['conditions_text', '条件内容']
  ])
];
export const sourceOutput = fields([
  ['contractNo', '契約番号'],
  ['equipmentName', '設備名称'],
  ['modelNo', '型番'],
  ['partName', '分解部名称'],
  ['partCode', '包装番号'],
  ['quantity', '数量'],
  ['quantityUnit', '数量単位'],
  ['widthMm', '幅 W（mm）'],
  ['depthMm', '奥行 D（mm）'],
  ['heightMm', '高さ H（mm）'],
  ['weightKg', '重量（kg）'],
  ['volumeM3', '体積（m³）'],
  ['containerText', 'コンテナ'],
  ['departurePort', '出発港'],
  ['destinationPort', '目的港'],
  ['freightAmount', '運送費'],
  ['fileName', '取込元ファイル'],
  ['sourceRow', 'Excel行']
]);
export const exportOutput = fields([
  ['export_no', '輸出番号'],
  ['invoice_no', 'インボイス番号'],
  ['export_date', '出荷日'],
  ['equipment', '設備名称'],
  ['models', '型番'],
  ['customer_name', '取引先'],
  ['containers', 'コンテナ']
]);
export const salesOutput = fields([
  ['order_no', '受注番号'],
  ['order_date', '受注日'],
  ['customer_name', '取引先'],
  ['total_amount', '金額'],
  ['currency_code', '通貨'],
  ['order_status', '受注状態']
]);
export const containerOutput = fields([
  ['export_no', '輸出番号'],
  ['export_date', '出荷日'],
  ['models', '型番'],
  ['customer_name', '取引先'],
  ['container_type', '箱種'],
  ['container_qty', '数量'],
  ['record_basis', '記録根拠']
]);
