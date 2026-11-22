<script setup lang="ts">
import { computed } from 'vue';
import type { ImportPreview } from '../api/types';
const props = defineProps<{ preview: ImportPreview }>();
const labels: Record<string, string> = {
  contractNo: '契約番号',
  sequenceNo: '明細番号',
  equipmentName: '設備名称',
  goods: '商品名',
  modelNo: '型番',
  maker: 'メーカー',
  manufacturingDate: '製造年月',
  partName: '分解部名称',
  partCode: '包装番号',
  quantity: '数量',
  widthMm: '幅 W',
  depthMm: '奥行 D',
  heightMm: '高さ H',
  weightKg: '重量',
  volumeM3: '体積',
  freightAmount: '運送費',
  containerText: 'コンテナ',
  departurePort: '出発港',
  destinationPort: '目的港',
  unitPrice: '単価',
  total: '明細金額',
  contractTotal: '契約総額',
  contractParty: '契約先'
};
const headers = computed(() =>
  Object.entries(props.preview.headers || {}).map(([key, value]) => ({
    label: labels[key] || key,
    value: String(value)
  }))
);
</script>
<template>
  <div class="import-preview-summary">
    <dl class="preview-file">
      <div>
        <dt>ファイル</dt>
        <dd>{{ preview.fileName }}</dd>
      </div>
      <div>
        <dt>シート</dt>
        <dd>
          {{ preview.sheetName }}<span v-if="preview.headerRow">（表頭 {{ preview.headerRow }} 行目）</span>
        </dd>
      </div>
    </dl>
    <dl class="preview-counts">
      <div>
        <dt>明細・案件</dt>
        <dd>{{ preview.rowCount ?? preview.recordCount ?? '—' }} 件</dd>
      </div>
      <div>
        <dt>契約</dt>
        <dd>{{ preview.contractCount ?? '—' }} 件</dd>
      </div>
      <div>
        <dt>要確認</dt>
        <dd>{{ preview.reviewRows ?? '—' }} 件</dd>
      </div>
      <div :class="{ 'has-error': preview.errorCount > 0 }">
        <dt>エラー</dt>
        <dd>{{ preview.errorCount ?? 0 }} 件</dd>
      </div>
    </dl>
    <el-alert
      v-if="preview.errorCount > 0 || preview.canImport === false"
      title="エラーがあります。元ファイルを修正して再度プレビューしてください。保存はできません。"
      type="error"
      show-icon
      :closable="false"
    />
    <el-alert
      v-if="preview.duplicates?.length"
      title="同一のファイル、または同一内容のデータが登録済みです。取込み履歴をご確認ください。"
      type="warning"
      show-icon
      :closable="false"
    />
    <el-alert
      v-else-if="preview.overlapContracts?.length"
      :title="`既存の契約番号を ${preview.overlapContracts.length} 件含む別内容の資料です。差分を確認してください。既存資料への自動統合・上書きは行いません。`"
      type="warning"
      show-icon
      :closable="false"
    />
    <ul v-if="preview.duplicates?.length" class="duplicate-batches">
      <li v-for="item in preview.duplicates" :key="item.batch_id ?? item.import_id">
        <span>取込管理番号：{{ item.batch_id ?? item.import_id }}</span
        ><span>ファイル名：{{ item.file_name }}</span>
      </li>
    </ul>
    <el-collapse v-if="headers.length"
      ><el-collapse-item title="読込項目の確認" name="headers"
        ><el-table :data="headers" border
          ><el-table-column prop="label" label="項目" min-width="140" /><el-table-column
            prop="value"
            label="Excelの列・見出し"
            min-width="260"
            ><template #default="s"
              ><span class="header-source">{{ s.row.value }}</span></template
            ></el-table-column
          ></el-table
        ></el-collapse-item
      ></el-collapse
    >
  </div>
</template>
<style scoped>
.import-preview-summary {
  margin: 20px 0;
}
.preview-file {
  margin: 0 0 16px;
  display: grid;
  gap: 8px;
}
.preview-file > div {
  display: grid;
  grid-template-columns: 70px minmax(0, 1fr);
  gap: 12px;
}
.preview-file dt {
  color: var(--app-secondary);
  font-size: var(--text-sm);
}
.preview-file dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: var(--text-sm);
}
.preview-counts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0 0 16px;
  gap: 8px;
  padding: 14px;
  background: var(--app-tint);
  border-radius: 8px;
}
.preview-counts dt {
  font-size: 0.75rem;
  color: var(--app-secondary);
}
.preview-counts dd {
  margin: 5px 0 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.has-error {
  color: #b42318;
}
.import-preview-summary .el-alert {
  margin-bottom: 12px;
}
.duplicate-batches {
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
.duplicate-batches li {
  display: grid;
  gap: 6px;
  margin-bottom: 12px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
}
.header-source {
  white-space: pre-wrap;
  line-height: 1.6;
}
@media (max-width: 640px) {
  .preview-counts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
