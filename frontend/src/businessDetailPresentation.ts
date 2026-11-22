import { packingFields, invoiceFields, currencyLabel, unitLabel } from './exportResultFields';
import { displayValue } from './api/display';

type Row = Record<string, string | null>;
export interface RecordDetail {
  canEdit?: boolean;
  kind: string;
  view: string;
  record: Row;
  sections: { key: string; title: string; rows: Row[] }[];
}
export interface DetailItem {
  key: string;
  label: string;
  value: string;
}
export interface DetailGroup {
  key: string;
  title: string;
  items: DetailItem[];
}
const labels: Record<string, string> = Object.fromEntries(
  [...packingFields, ...invoiceFields].map(f => [f.key, f.label])
);
Object.assign(labels, {
  registration_method: '登録方法',
  part_code: '包装番号',
  batch_id: '取込管理番号',
  source_batch_id: '取込管理番号',
  file_name: '取込元ファイル',
  sheet_name: 'シート名',
  source_row: '資料の行番号',
  created_by: '登録者',
  created_at: '登録日時',
  updated_by: '最終更新者',
  updated_at: '最終更新日時',
  currency_code: '通貨'
});
function item(row: Row, key: string): DetailItem {
  const raw = row[key];
  let value = displayValue(raw);
  if (raw) {
    if (key === 'quantity_unit') value = unitLabel(raw);
    else if (key === 'currency_code') value = currencyLabel(raw);
  }
  return { key, label: labels[key] || '補足情報', value };
}
function group(key: string, title: string, row: Row, keys: string[], includeEmpty = true): DetailGroup {
  return {
    key,
    title,
    items: keys.filter(k => includeEmpty || (row[k] != null && row[k] !== '')).map(k => item(row, k))
  };
}
// The API already supplies exact decimal strings. Never display numbers parsed from source JSON.
function sourceDocument(data: RecordDetail): Record<string, unknown> | null {
  const text = data.sections.find(s => s.key === 'source')?.rows[0]?.data;
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
export function mainGroups(data: RecordDetail): DetailGroup[] {
  const record = { ...data.record };
  const source = sourceDocument(data);
  record.part_code = typeof source?.partCode === 'string' ? source.partCode : null;
  if (data.view === 'invoice')
    return [
      group('basic', '商品情報', record, [
        'contract_no',
        ...(data.kind === 'registration' ? [] : ['sequence_no']),
        'equipment_name',
        'model_no',
        'manufacturer',
        'manufacturing_date'
      ]),
      group('amounts', '数量・金額', record, [
        'quantity',
        'quantity_unit',
        'unit_price',
        'line_amount',
        'currency_code'
      ]),
      group('contract', '契約情報', record, ['contract_party', 'contract_total'])
    ];
  const basic = group('basic', '設備・包装情報', record, [
    'contract_no',
    ...(data.kind === 'registration' ? [] : ['sequence_no']),
    'equipment_name',
    'model_no',
    'manufacturer',
    'part_name',
    'part_code'
  ]);
  basic.items.find(field => field.key === 'equipment_name')!.label = '設備名称';
  return [
    basic,
    group('dimensions', '数量・寸法・重量', record, [
      'quantity',
      'quantity_unit',
      'width_mm',
      'depth_mm',
      'height_mm',
      'weight_kg',
      'volume_m3'
    ]),
    group('transport', '輸送情報', record, ['container_text', 'departure_port', 'destination_port', 'freight_amount'])
  ];
}
export function provenanceGroup(data: RecordDetail): DetailGroup {
  const batch = data.sections.find(s => s.key === 'batch')?.rows[0] || {};
  const source = data.sections.find(s => s.key === 'source')?.rows[0] || {};
  const registration = data.sections.find(s => s.key === 'registration')?.rows[0] || {};
  return group(
    'provenance',
    '資料・登録情報',
    {
      ...data.record,
      ...batch,
      ...source,
      ...registration,
      registration_method:
        data.kind === 'registration' || source.registration_by ? '手入力' : batch.file_name ? 'Excel取込' : null,
      created_by: source.registration_by || registration.created_by || batch.created_by || source.created_by,
      created_at: source.registered_at || registration.created_at || batch.created_at || source.created_at
    },
    [
      'registration_method',
      'batch_id',
      'file_name',
      'sheet_name',
      'source_row',
      'created_by',
      'created_at',
      'updated_by',
      'updated_at'
    ],
    false
  );
}
const sourceColumns: Record<string, string> = {
  B: '契約番号',
  C: '明細番号',
  D: '設備名称',
  E: '型番',
  F: '分解部名称',
  G: '包装番号',
  H: '数量',
  I: '幅',
  J: '奥行',
  K: '高さ',
  L: '重量',
  M: '体積',
  N: 'コンテナ',
  O: '出発港',
  P: '目的港'
};
/** A source notice without its spreadsheet position ("Excel 2192行：", "H2192 "): only what needs checking. */
export function noticeText(warning: string): string {
  return warning
    .replace(/^\s*Excel\s*\d+(?:\s*[〜~-]\s*\d+)?\s*行\s*(?:[A-Z]{1,3}\d+\s*)?[：:・]?\s*/, '')
    .replace(/^[A-Z]{1,3}\d+\s+/, '')
    .trim();
}
export function sourceNotices(data: RecordDetail): string[] {
  if (data.kind !== 'source' && data.kind !== 'invoice-source') return [];
  const source = sourceDocument(data);
  if (!source) return ['資料の確認事項を読み込めませんでした。取込み履歴で元資料を確認してください。'];
  if (!Array.isArray(source.warnings)) return ['確認事項は記録されていません。元資料の内容を確認してください。'];
  return [
    ...new Set(
      source.warnings
        .filter((w): w is string => typeof w === 'string')
        .map(noticeText)
        .filter(Boolean)
        .map(w => {
          if (w.startsWith('設備名がD:E結合'))
            return '資料の書式に合わせて型番と分解部名称を読み込んでいます。内容を確認してください。';
          if (w.startsWith('G/H列の数量'))
            return '資料に合わせて数量と包装番号の位置を入れ替えて読み込んでいます。内容を確認してください。';
          if (w.startsWith('数量単位はPALLET')) return '数量の単位はパレットです。個数とは分けて確認してください。';
          return w
            .replace(/^([B-Q])\d*[:：]\s*/, (_, column: string) => (sourceColumns[column] || '資料') + '：')
            .replaceAll('W(mm)', '幅（mm）')
            .replaceAll('D(mm)', '奥行（mm）')
            .replaceAll('H(mm)', '高さ（mm）');
        })
    )
  ];
}
