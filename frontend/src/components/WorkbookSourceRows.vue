<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, canImportData, errorMessage } from '../api/http';
import { displayValue } from '../api/display';
import { formatDateTime } from '../dateTime';
import { useDetailColumns } from '../composables/detailColumns';
import ImportReviewDialog from './ImportReviewDialog.vue';
import type { SourceRow } from '../api/types';
const props = defineProps<{ kind: 'packing' | 'invoice'; rows: SourceRow[]; loading?: boolean }>();
const columns = useDetailColumns(),
  selected = ref<SourceRow | null>(null),
  marking = ref(false);
// Saved rows with review reasons can be marked as checked (the server checks who may).
const canMark = computed(() => !!selected.value?.sourceId && !!selected.value.warnings?.length && canImportData());
async function mark(confirmed: boolean) {
  const row = selected.value;
  if (!row || marking.value) return;
  marking.value = true;
  try {
    const r = await api<{ reviewConfirmedAt: string | null; reviewConfirmedBy: string | null }>(
      `/business-records/${props.kind === 'packing' ? 'source' : 'invoice-source'}/${row.sourceId}/review`,
      { method: 'POST', body: JSON.stringify({ confirmed }) }
    );
    row.reviewConfirmedAt = r.reviewConfirmedAt;
    row.reviewConfirmedBy = r.reviewConfirmedBy;
    ElMessage.success(confirmed ? '確認済みにしました' : '確認済みを取り消しました');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  } finally {
    marking.value = false;
  }
}
function reviewLabel(row: SourceRow) {
  if (row.errors?.length) return 'エラー';
  if (!row.warnings?.length) return '詳細';
  return row.reviewConfirmedAt ? '確認済み' : '要確認';
}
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
          :type="
            s.row.errors?.length
              ? 'danger'
              : s.row.warnings?.length
                ? s.row.reviewConfirmedAt
                  ? 'success'
                  : 'warning'
                : undefined
          "
          :plain="!!s.row.reviewConfirmedAt"
          @click="selected = s.row"
          >{{ reviewLabel(s.row) }}</el-button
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
      <div v-if="selected.sourceId && selected.warnings?.length" class="review-mark">
        <span v-if="selected.reviewConfirmedAt" class="review-mark-done"
          >確認済み（{{ selected.reviewConfirmedBy }}・{{ formatDateTime(String(selected.reviewConfirmedAt)) }}）</span
        ><span v-else class="review-mark-open">未確認</span
        ><template v-if="canMark"
          ><el-button v-if="!selected.reviewConfirmedAt" type="primary" :loading="marking" @click="mark(true)"
            >確認済みにする</el-button
          ><el-button v-else :loading="marking" @click="mark(false)">確認済みを取り消す</el-button></template
        >
      </div>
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
.review-mark {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 0 0 14px;
  font-size: var(--text-sm);
}
.review-mark-done {
  color: var(--el-color-success);
}
.review-mark-open {
  color: #775a26;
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
