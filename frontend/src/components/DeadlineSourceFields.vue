<script setup lang="ts">
import { computed } from 'vue';
import { displayValue } from '../api/display';
import type { DeadlineEntry } from '../api/types';
const props = defineProps<{ source: DeadlineEntry }>();
const fields = [
  ['contractNo', '契約番号'],
  ['productName', '商品名'],
  ['modelNo', '型番'],
  ['exportPermitNo', '輸出許可番号'],
  ['servicePermitNo', '役務許可番号'],
  ['permitDate', '輸出許可日'],
  ['validUntil', '有効期限'],
  ['installationDate', '設置予定日（原票記載）'],
  ['reportDueDate', '報告提出期限'],
  ['blDate', '貨物B/L日付'],
  ['personInCharge', '担当者'],
  ['responsiblePerson', '責任者'],
  ['conditions', '条件内容']
];
const cells = computed(() =>
  Object.entries(props.source.rawCells || {}).map(([cell, value]) => ({
    cell,
    value: typeof value === 'object' ? '—' : displayValue(value),
    formula: displayValue(props.source.formulas?.[cell]),
    original: displayValue(props.source.cellEvidence?.[cell]?.value),
    format: displayValue(props.source.cellEvidence?.[cell]?.numberFormat)
  }))
);
</script>
<template>
  <div class="deadline-source-fields">
    <el-descriptions :column="1" border
      ><el-descriptions-item v-for="[key, label] in fields" :key="key" :label="label"
        ><span class="source-value">{{ displayValue(source[key]) }}</span></el-descriptions-item
      ></el-descriptions
    >
    <el-collapse v-if="cells.length"
      ><el-collapse-item title="元セル・数式・結合範囲"
        ><el-table :data="cells" border max-height="420"
          ><el-table-column prop="cell" label="セル" width="90" /><el-table-column
            prop="value"
            label="原文"
            min-width="240"
            ><template #default="s"
              ><span class="source-value">{{ s.row.value }}</span></template
            ></el-table-column
          ><el-table-column
            v-if="source.cellEvidence"
            prop="original"
            label="Excel保存値"
            min-width="170"
            show-overflow-tooltip /><el-table-column
            v-if="source.cellEvidence"
            prop="format"
            label="表示形式"
            min-width="160"
            show-overflow-tooltip /><el-table-column
            prop="formula"
            label="数式（再計算なし）"
            min-width="220"
            show-overflow-tooltip
        /></el-table>
        <div v-if="source.merges?.length" class="source-merges">
          <span v-for="merge in source.merges" :key="merge">{{ merge }}</span>
        </div></el-collapse-item
      ></el-collapse
    >
  </div>
</template>
<style scoped>
.source-value {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.8;
}
.deadline-source-fields {
  min-width: 0;
}
.deadline-source-fields :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.deadline-source-fields :deep(.el-descriptions__label) {
  width: 13rem;
  overflow-wrap: anywhere;
}
.deadline-source-fields :deep(.el-descriptions__content) {
  overflow-wrap: anywhere;
}
.source-merges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 12px;
  color: var(--app-secondary);
  font-size: var(--text-sm);
}
@media (max-width: 640px) {
  .deadline-source-fields :deep(.el-descriptions__label) {
    width: 42%;
  }
}
</style>
