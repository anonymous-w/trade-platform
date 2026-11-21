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
  manufacture_year: '製造年',
  invoice_no: 'インボイス番号',
  invoice_total: 'インボイス合計',
  batch_id: '取込管理番号',
  source_batch_id: '取込管理番号',
  file_name: '取込元ファイル',
  sheet_name: 'シート名',
  source_row: '資料の行番号',
  created_by: '登録者',
  created_at: '登録日時',
  updated_by: '最終更新者',
  updated_at: '最終更新日時',
  export_no: '輸出管理番号',
  export_date: '輸出日',
  dest_country_code: '仕向国コード',
  destination_name: '仕向先',
  destination_address: '仕向先住所',
  ship_from: '出発地',
  ship_to: '到着地',
  transport_mode: '輸送方法',
  shipper_name: '荷送人',
  shipper_address: '荷送人住所',
  vessel: '船名',
  etd_date: '出発予定日',
  eta_date: '到着予定日',
  permit_no: '輸出許可番号',
  export_status: '輸出状況',
  remarks: '備考',
  serial_no: '製造番号',
  product_code: '商品コード',
  product_name: '商品名',
  category: '商品区分',
  packing_no: 'パッキングリスト番号',
  document_date: '書類日付',
  case_mark: '荷印',
  package_count_reported: '書類記載の包装数',
  total_gross_weight_kg_reported: '書類記載の総重量（kg）',
  total_volume_m3_reported: '書類記載の総体積（m³）',
  container_type: 'コンテナ種類',
  record_basis: 'コンテナ情報の区分',
  container_qty: 'コンテナ数量',
  container_no_text: 'コンテナ番号',
  source_text: '資料の記載内容',
  invoice_date: 'インボイス日付',
  to_party: 'インボイス宛先',
  delivery_end_user: '納入先・最終使用者',
  total_quantity: 'インボイス総数量',
  total_unit: '総数量の単位',
  total_amount: '合計金額',
  currency_code: '通貨',
  export_control_class: '輸出管理区分',
  export_permit_no: '輸出許可番号',
  export_permit_expiry: '輸出許可有効期限',
  end_use_check_date: '用途確認日',
  end_use_check_company: '用途確認会社',
  end_use_check_person: '用途確認担当者',
  foreign_exchange_class: '外為法区分',
  tech_service_permit_no: '技術提供許可番号',
  packing_date: '梱包日',
  packing_company: '梱包会社',
  packing_contact: '梱包担当者',
  order_no: '受注番号',
  order_date: '受注日',
  delivery_due_date: '納期',
  order_status: '受注状況'
});
const codeLabels: Record<string, Record<string, string>> = {
  export_status: { DRAFT: '下書き', APPLYING: '申請中', APPROVED: '承認済み', EXPORTED: '輸出済み', CANCELLED: '取消' },
  order_status: { DRAFT: '下書き', CONFIRMED: '確定', SHIPPED: '出荷済み', CANCELLED: '取消' },
  transport_mode: { SEA: '海上輸送', AIR: '航空輸送', LAND: '陸上輸送' },
  record_basis: { PLANNED: '計画', DOCUMENTED: '書類記載', ACTUAL: '実績' }
};
function item(row: Row, key: string): DetailItem {
  const raw = row[key];
  let value = displayValue(raw);
  if (raw) {
    if (key === 'quantity_unit' || key === 'total_unit') value = unitLabel(raw);
    else if (key === 'currency_code') value = currencyLabel(raw);
    else if (codeLabels[key]) value = codeLabels[key][raw] || raw;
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
  const packing = data.sections.find(s => s.key === 'packing')?.rows[0];
  record.part_code = typeof source?.partCode === 'string' ? source.partCode : packing?.part_code || null;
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
        'invoice_total',
        'currency_code'
      ]),
      group('contract', '契約情報', record, ['contract_party', 'contract_total', 'invoice_no'])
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
const sectionSpecs: Record<string, { title: string; keys: string[] }> = {
  export: {
    title: '輸出案件',
    keys: [
      'export_no',
      'contract_no',
      'export_date',
      'export_status',
      'dest_country_code',
      'destination_name',
      'destination_address',
      'ship_from',
      'ship_to',
      'transport_mode',
      'shipper_name',
      'shipper_address',
      'vessel',
      'etd_date',
      'eta_date',
      'permit_no',
      'remarks'
    ]
  },
  packingHeader: {
    title: 'パッキングリスト書類',
    keys: [
      'packing_no',
      'document_date',
      'case_mark',
      'package_count_reported',
      'total_gross_weight_kg_reported',
      'total_volume_m3_reported',
      'remarks'
    ]
  },
  equipment: { title: '関連設備', keys: ['equipment_name', 'model_no', 'serial_no', 'quantity', 'remarks'] },
  product: { title: '関連商品マスタ', keys: ['product_code', 'product_name', 'model_no', 'manufacturer', 'remarks'] },
  containers: {
    title: 'コンテナ記録',
    keys: ['container_type', 'record_basis', 'container_qty', 'container_no_text', 'source_text', 'remarks']
  },
  invoice: {
    title: 'インボイス書類',
    keys: [
      'invoice_no',
      'invoice_date',
      'contract_no',
      'ship_from',
      'ship_to',
      'case_mark',
      'to_party',
      'delivery_end_user',
      'currency_code',
      'total_quantity',
      'total_unit',
      'total_amount',
      'export_control_class',
      'export_permit_no',
      'export_permit_expiry',
      'end_use_check_date',
      'end_use_check_company',
      'end_use_check_person',
      'foreign_exchange_class',
      'tech_service_permit_no',
      'packing_date',
      'packing_company',
      'packing_contact'
    ]
  },
  order: {
    title: '関連受注',
    keys: ['order_no', 'order_date', 'delivery_due_date', 'currency_code', 'total_amount', 'order_status', 'remarks']
  }
};
export function relatedGroups(data: RecordDetail): DetailGroup[] {
  return data.sections.flatMap(section => {
    const spec = sectionSpecs[section.key];
    if (!spec) return [];
    return section.rows
      .map((row, index) =>
        group(
          section.key + '-' + index,
          spec.title + (section.rows.length > 1 ? ' ' + (index + 1) : ''),
          row,
          spec.keys,
          false
        )
      )
      .filter(g => g.items.length);
  });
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
