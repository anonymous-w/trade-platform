export interface RegistrationField {
  key: string;
  label: string;
  required?: boolean;
  numeric?: boolean;
  max?: number;
}
export const registrationGroups: { title: string; fields: RegistrationField[] }[] = [
  {
    title: '輸出案件情報',
    fields: [
      { key: 'contractNo', label: '契約番号', required: true, max: 50 },
      { key: 'equipmentName', label: '設備名称', required: true, max: 300 },
      { key: 'modelNo', label: '型番', max: 100 },
      { key: 'manufacturer', label: 'メーカー', max: 200 },
      { key: 'partName', label: '分解部名称', max: 200 },
      { key: 'quantity', label: '数量', required: true, numeric: true }
    ]
  },
  {
    title: '寸法・重量情報',
    fields: [
      { key: 'widthMm', label: '幅 W（mm）', numeric: true },
      { key: 'depthMm', label: '奥行 D（mm）', numeric: true },
      { key: 'heightMm', label: '高さ H（mm）', numeric: true },
      { key: 'weightKg', label: '重量（kg）', numeric: true },
      { key: 'volumeM3', label: '体積（m³）', numeric: true },
      { key: 'containerText', label: 'コンテナ', max: 200 }
    ]
  },
  {
    title: '輸送情報',
    fields: [
      { key: 'departurePort', label: '出発港', max: 200 },
      { key: 'destinationPort', label: '目的港', max: 200 }
    ]
  }
];
export const emptyRegistration = (): Record<string, string> =>
  Object.fromEntries(registrationGroups.flatMap(g => g.fields.map(f => [f.key, ''])));
