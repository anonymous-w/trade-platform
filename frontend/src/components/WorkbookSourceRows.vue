<script setup lang="ts">
import { computed, ref } from 'vue';
import { displayValue } from '../api/display';
import { useDetailColumns } from '../composables/detailColumns';
import ImportReviewDialog from './ImportReviewDialog.vue';
import type { SourceRow } from '../api/types';
const props = defineProps<{ kind: 'packing' | 'invoice'; rows: SourceRow[]; loading?: boolean }>();
const columns = useDetailColumns(),
  selected = ref<SourceRow | null>(null);
const packing = [
  ['sequenceNo', '明細番号', 84],
  ['contractNo', '契約番号', 140],
  ['equipmentName', '設備名称', 210],
  ['modelNo', '型番', 170],
  ['partName', '分解部名称', 160],
  ['partCode', '包装番号', 100],
  ['quantity', '数量', 100],
  ['quantityUnit', '数量単位', 95],
  ['widthMm', '幅 W（mm）', 115],
  ['depthMm', '奥行 D（mm）', 125],
  ['heightMm', '高さ H（mm）', 125],
  ['weightKg', '重量（kg）', 115],
  ['volumeM3', '体積（m³）', 165],
  ['containerText', 'コンテナ', 140],
  ['departurePort', '出発港', 120],
  ['destinationPort', '目的港', 120],
  ['freightAmount', '運送費', 140]
] as const;
const invoice = [
  ['contractNo', '契約番号', 140],
  ['sequenceNo', '明細番号', 84],
  ['goods', '商品名', 210],
  ['modelNo', '型番', 170],
  ['maker', 'メーカー', 210],
  ['manufacturingDate', '製造年月', 120],
  ['quantity', '数量（SET）', 120],
  ['unitPrice', '単価（JPY）', 160],
  ['total', '明細金額（JPY）', 170],
  ['contractTotal', '契約総額（JPY）', 180],
  ['contractParty', '契約先', 250]
] as const;
const fields = computed(() => (props.kind === 'packing' ? packing : invoice));
const cells = computed(() =>
  Object.entries(selected.value?.rawCells || {}).map(([column, value]) => ({
    cell: column + selected.value!.sourceRow,
    ...value
  }))
);
</script>
<template>
  <el-table
    :data="rows"
    v-loading="loading"
    border
    stripe
    max-height="480"
    row-key="sourceRow"
    scrollbar-always-on
    empty-text="該当する資料行がありません"
    ><el-table-column prop="sourceRow" label="Excel行" width="90" /><el-table-column
      label="確認"
      width="108"
      fixed="right"
      ><template #default="s"
        ><el-button
          size="small"
          :type="s.row.errors?.length ? 'danger' : s.row.warnings?.length ? 'warning' : undefined"
          @click="selected = s.row"
          >{{ s.row.errors?.length ? 'エラー' : s.row.warnings?.length ? '要確認' : '詳細' }}</el-button
        ></template
      ></el-table-column
    ><el-table-column
      v-for="[key, label, width] in fields"
      :key="key"
      :label="label"
      :min-width="width"
      show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row[key]) }}</template></el-table-column
    ></el-table
  >
  <ImportReviewDialog :open="!!selected" title="原資料の確認" @close="selected = null"
    ><template v-if="selected"
      ><p class="row-heading">Excel {{ selected.sourceRow }} 行</p>
      <el-alert v-for="(e, i) in selected.errors || []" :key="'e' + i" :title="e" type="error" :closable="false" />
      <ul v-if="selected.warnings?.length" class="review-reasons">
        <li v-for="(w, i) in selected.warnings" :key="i">{{ w }}</li>
      </ul>
      <el-descriptions :column="columns" border
        ><el-descriptions-item v-for="[key, label] in fields" :key="key" :label="label"
          ><span class="source-text">{{ displayValue(selected[key]) }}</span></el-descriptions-item
        ></el-descriptions
      ><el-collapse
        ><el-collapse-item title="元セル・保存済み数式結果・結合範囲"
          ><el-table :data="cells" border max-height="420" scrollbar-always-on
            ><el-table-column prop="cell" label="セル" width="90" /><el-table-column
              label="原文・保存値"
              min-width="240"
              ><template #default="s"
                ><span class="source-text">{{ displayValue(s.row.value) }}</span></template
              ></el-table-column
            ><el-table-column label="数式（再計算なし）" min-width="260"
              ><template #default="s">{{ displayValue(s.row.formula) }}</template></el-table-column
            ><el-table-column label="結合範囲" min-width="160"
              ><template #default="s">{{ displayValue(s.row.mergedRange) }}</template></el-table-column
            ></el-table
          ></el-collapse-item
        ></el-collapse
      ></template
    ></ImportReviewDialog
  >
</template>
<style scoped>
.row-heading {
  font-weight: 600;
  margin: 0 0 14px;
}
.review-reasons {
  background: #fff8e8;
  border: 1px solid #f0ddb2;
  border-radius: 8px;
  padding: 14px 18px 14px 34px;
  line-height: 1.8;
  color: #775a26;
  font-size: var(--text-sm);
}
.source-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
:deep(.el-descriptions__table) {
  table-layout: fixed;
}
:deep(.el-descriptions__label) {
  overflow-wrap: anywhere;
}
:deep(.el-alert) {
  margin-bottom: 12px;
}
</style>
