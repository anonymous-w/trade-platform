<script setup lang="ts">
import type { ExportRow } from '../api/types';
import { inject } from 'vue';
import { outputSelectionKey } from '../searchOutput';
const outputSelection = inject(outputSelectionKey, undefined);

import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { displayValue, formatAmount } from '../api/display';
import { currencyLabel, unitLabel } from '../exportResultFields';
import { tableOrder, type SortOrder } from '../composables/listQuery';
const props = defineProps<{
  rows: ExportRow[];
  busy: boolean;
  offset?: number;
  sortKey?: string;
  sortOrder?: SortOrder;
}>();
const emit = defineEmits<{ detail: [row: ExportRow]; sort: [key: string, order: SortOrder | null] }>();
// Header sorting is done by the server across all pages; the table only reports the clicked column.
function onSortChange({ prop, order }: { prop: string; order: string | null }) {
  emit('sort', prop, order === 'ascending' ? 'asc' : order === 'descending' ? 'desc' : null);
}
const pinContract = ref(false);
let screen: MediaQueryList | undefined;
function updatePin() {
  pinContract.value = screen?.matches || false;
}
onMounted(() => {
  screen = window.matchMedia('(min-width:960px)');
  updatePin();
  screen.addEventListener('change', updatePin);
});
onBeforeUnmount(() => screen?.removeEventListener('change', updatePin));
const currencies = computed(() => [...new Set(props.rows.map(r => r.currency_code || ''))]);
const currencyCaption = computed(() =>
  currencies.value.length === 1 && currencies.value[0] ? '（' + currencyLabel(currencies.value[0]) + '）' : '（原通貨）'
);
</script>
<template>
  <el-table
    :ref="outputSelection?.setTable"
    @row-click="outputSelection?.onRowClick"
    :row-class-name="outputSelection?.rowClass"
    @select="outputSelection?.onSelect"
    @select-all="outputSelection?.onSelectAll"
    class="invoice-results"
    :data="rows"
    v-loading="busy"
    element-loading-text="読み込み中…"
    element-loading-background="rgba(255,255,255,.82)"
    border
    stripe
    scrollbar-always-on
    :scrollbar-tabindex="0"
    :max-height="560"
    empty-text="該当するデータがありません"
    :row-key="(r: ExportRow) => `${r.kind}:${r.record_id}`"
    :default-sort="sortKey ? { prop: sortKey, order: tableOrder(sortOrder || 'asc') } : undefined"
    @sort-change="onSortChange"
  >
    <el-table-column v-if="outputSelection" type="selection" width="46" fixed="left" />
    <el-table-column label="No." width="64" align="center" :fixed="pinContract ? 'left' : false"
      ><template #default="s">{{ (offset || 0) + s.$index + 1 }}</template></el-table-column
    >
    <el-table-column
      label="契約番号"
      prop="contract"
      sortable="custom"
      min-width="125"
      :fixed="pinContract ? 'left' : false"
      show-overflow-tooltip
      ><template #default="s"
        ><span class="contract-value">{{ displayValue(s.row.contract_no) }}</span></template
      ></el-table-column
    >
    <el-table-column label="商品名" prop="equipment" sortable="custom" min-width="190" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.equipment_name) }}</template></el-table-column
    >
    <el-table-column label="型番" prop="model" sortable="custom" min-width="155" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.model_no) }}</template></el-table-column
    >
    <el-table-column label="メーカー" prop="manufacturer" sortable="custom" min-width="190" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.manufacturer) }}</template></el-table-column
    >
    <el-table-column label="製造年月" min-width="120"
      ><template #default="s">{{ displayValue(s.row.manufacturing_date) }}</template></el-table-column
    >
    <el-table-column label="数量" prop="quantity" sortable="custom" min-width="104" align="right"
      ><template #default="s"
        >{{ displayValue(s.row.quantity)
        }}<span v-if="s.row.quantity != null && s.row.quantity_unit">{{
          ' ' + unitLabel(s.row.quantity_unit)
        }}</span></template
      ></el-table-column
    >
    <el-table-column
      v-for="c in [
        { key: 'unit_price', label: '単価' },
        { key: 'line_amount', label: '明細金額' }
      ]"
      :key="c.key"
      :prop="c.key === 'line_amount' ? 'amount' : undefined"
      :sortable="c.key === 'line_amount' ? 'custom' : false"
      :label="c.label + currencyCaption"
      min-width="140"
      align="right"
      ><template #default="s"
        >{{ formatAmount(s.row[c.key])
        }}<span v-if="s.row[c.key] != null && s.row.currency_code && currencies.length !== 1">{{
          ' ' + currencyLabel(s.row.currency_code)
        }}</span></template
      ></el-table-column
    >
    <el-table-column label="契約総額" min-width="150" align="right"
      ><template #default="s">{{ formatAmount(s.row.contract_total) }}</template></el-table-column
    >
    <el-table-column label="契約先" min-width="220" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.contract_party) }}</template></el-table-column
    >
    <el-table-column label="操作" width="72" fixed="right" align="center"
      ><template #default="s"
        ><el-button size="small" @click="$emit('detail', s.row)">詳細</el-button></template
      ></el-table-column
    >
  </el-table>
</template>

<style scoped>
.invoice-results {
  font-size: clamp(0.8125rem, 0.78rem + 0.08vw, 0.875rem);
  font-family: var(--app-font);
}
.invoice-results :deep(.el-table__cell) {
  padding: 7px 0;
}
.invoice-results :deep(.cell) {
  padding: 0 8px;
  line-height: 1.5;
}
.invoice-results :deep(th .cell) {
  white-space: normal;
  word-break: keep-all;
  line-height: 1.5;
}
.invoice-results :deep(td.el-table__cell) {
  border-right-color: transparent;
}
.invoice-results :deep(td.is-right .cell) {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.contract-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
