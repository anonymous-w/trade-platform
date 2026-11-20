export type ManualType = 'invoice' | 'monitor';
export interface ManualField {
  key: string;
  label: string;
  required?: boolean;
  numeric?: boolean;
  zero?: boolean;
  date?: boolean;
  multiline?: boolean;
  max?: number;
  initial?: string;
}
export const manualGroups: Record<ManualType, { title: string; fields: ManualField[] }[]> = {
  invoice: [
    {
      title: '契約・商品情報',
      fields: [
        { key: 'contractNo', label: '契約番号', required: true, max: 200 },
        { key: 'goods', label: '商品名', required: true, multiline: true },
        { key: 'modelNo', label: '型番', multiline: true },
        { key: 'maker', label: 'メーカー', multiline: true },
        { key: 'manufacturingDate', label: '製造年月' },
        { key: 'contractParty', label: '契約先', multiline: true }
      ]
    },
    {
      title: '数量・金額情報',
      fields: [
        { key: 'quantity', label: '数量', required: true, numeric: true },
        { key: 'quantityUnit', label: '数量単位', initial: 'SET' },
        { key: 'currencyCode', label: '通貨', required: true, max: 3, initial: 'JPY' },
        { key: 'unitPrice', label: '単価', numeric: true, zero: true },
        { key: 'total', label: '明細金額', numeric: true, zero: true },
        { key: 'contractTotal', label: '契約総額', numeric: true, zero: true }
      ]
    }
  ],
  monitor: [
    {
      title: '契約・許可情報',
      fields: [
        { key: 'contractNo', label: '契約番号', required: true, max: 200 },
        { key: 'productName', label: '商品名', required: true, multiline: true },
        { key: 'modelNo', label: '型番', multiline: true },
        { key: 'exportPermitNo', label: '輸出許可番号' },
        { key: 'servicePermitNo', label: '役務許可番号' }
      ]
    },
    {
      title: '期限情報',
      fields: [
        { key: 'permitDate', label: '許可日', date: true },
        { key: 'validUntil', label: '有効期限', date: true },
        { key: 'installationDate', label: '設置日', date: true },
        { key: 'reportDueDate', label: '設置完了報告提出期限', date: true },
        { key: 'blDate', label: '貨物B/L日付', date: true }
      ]
    },
    {
      title: '年度別記録',
      // One row per year: the record text and the dates the deadline reminders use.
      fields: Array.from({ length: 5 }, (_, i) => [
        { key: `year${i + 1}Text`, label: `${i + 1}年目の記録`, multiline: true },
        { key: `year${i + 1}Due`, label: `${i + 1}年目 期限日`, date: true },
        { key: `year${i + 1}Planned`, label: `${i + 1}年目 予定日`, date: true },
        { key: `year${i + 1}Completed`, label: `${i + 1}年目 完了日`, date: true }
      ]).flat()
    },
    {
      title: '担当・条件',
      fields: [
        { key: 'personInCharge', label: '担当者' },
        { key: 'responsiblePerson', label: '責任者' },
        { key: 'conditions', label: '条件内容', multiline: true }
      ]
    }
  ]
};
export const emptyManual = (type: ManualType): Record<string, string> =>
  Object.fromEntries(manualGroups[type].flatMap(group => group.fields.map(field => [field.key, field.initial || ''])));
