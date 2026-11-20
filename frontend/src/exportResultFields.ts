export interface ResultField {
  key: string;
  label: string;
}
export const packingFields: ResultField[] = [
  { key: 'contract_no', label: '契約番号' },
  { key: 'sequence_no', label: '明細番号' },
  { key: 'equipment_name', label: '設備名称' },
  { key: 'model_no', label: '型番' },
  { key: 'part_name', label: '分解部名称' },
  { key: 'quantity', label: '数量' },
  { key: 'quantity_unit', label: '数量の単位' },
  { key: 'width_mm', label: '幅 W（mm）' },
  { key: 'depth_mm', label: '奥行 D（mm）' },
  { key: 'height_mm', label: '高さ H（mm）' },
  { key: 'weight_kg', label: '重量（kg）' },
  { key: 'volume_m3', label: '体積（m³）' },
  { key: 'container_text', label: 'コンテナ' },
  { key: 'departure_port', label: '出発港' },
  { key: 'destination_port', label: '目的港' },
  { key: 'freight_amount', label: '運送費' }
];
export const invoiceFields: ResultField[] = [
  { key: 'contract_no', label: '契約番号' },
  { key: 'sequence_no', label: '明細番号' },
  { key: 'equipment_name', label: '商品名' },
  { key: 'model_no', label: '型番' },
  { key: 'manufacturer', label: 'メーカー' },
  { key: 'manufacturing_date', label: '製造年月' },
  { key: 'quantity', label: '数量' },
  { key: 'quantity_unit', label: '数量の単位' },
  { key: 'unit_price', label: '単価' },
  { key: 'line_amount', label: '明細金額' },
  { key: 'contract_total', label: '契約総額' },
  { key: 'contract_party', label: '契約先' }
];
export const extraFields: ResultField[] = [
  { key: 'manufacturer', label: 'メーカー' },
  { key: 'invoice_no', label: 'インボイス番号' },
  { key: 'invoice_total', label: 'インボイス合計' },
  { key: 'currency_code', label: 'インボイスの通貨' },
  { key: 'file_name', label: '取込元ファイル' },
  { key: 'manufacture_year', label: '製造年' }
];
export const resultSources: Record<string, string> = {
  registration: '手入力・未確定',
  source: 'Excel原資料・未確認',
  export: '登録済み輸出',
  invoice: '登録済みインボイス',
  'invoice-source': 'インボイス原資料・未確認'
};
// Translate labels only. Quantities, amounts and their original units are never converted.
export const unitLabel = (value: string) => ({ PCS: '個', SET: 'セット', PALLET: 'パレット' })[value] || value;
export const currencyLabel = (value: string) =>
  ({ JPY: '円', USD: '米ドル', EUR: 'ユーロ', CNY: '人民元' })[value] || value;
