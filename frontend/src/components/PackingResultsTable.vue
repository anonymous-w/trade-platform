<script setup lang="ts">
import type { ExportRow } from '../api/types';
import { inject } from 'vue';
import { outputSelectionKey } from '../searchOutput';
const outputSelection = inject(outputSelectionKey, undefined);

import { onBeforeUnmount, onMounted, ref } from 'vue';
import { displayValue } from '../api/display';
import { unitLabel } from '../exportResultFields';
import { tableOrder, type SortOrder } from '../composables/listQuery';
defineProps<{ rows: ExportRow[]; busy: boolean; offset?: number; sortKey?: string; sortOrder?: SortOrder }>();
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
</script>
<template>
  <el-table
    :ref="outputSelection?.setTable"
    @row-click="outputSelection?.onRowClick"
    :row-class-name="outputSelection?.rowClass"
    @select="outputSelection?.onSelect"
    @select-all="outputSelection?.onSelectAll"
    class="packing-results"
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
      min-width="124"
      :fixed="pinContract ? 'left' : false"
      show-overflow-tooltip
      ><template #default="s"
        ><span class="contract-value">{{ displayValue(s.row.contract_no) }}</span></template
      ></el-table-column
    >
    <el-table-column label="設備情報" align="center">
      <el-table-column label="設備名称" prop="equipment" sortable="custom" min-width="144" show-overflow-tooltip
        ><template #default="s">{{ displayValue(s.row.equipment_name) }}</template></el-table-column
      >
      <el-table-column label="型番" prop="model" sortable="custom" min-width="112" show-overflow-tooltip
        ><template #default="s">{{ displayValue(s.row.model_no) }}</template></el-table-column
      >
    </el-table-column>
    <el-table-column label="分解部名称" min-width="96" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.part_name) }}</template></el-table-column
    >
    <el-table-column
      label="数量"
      prop="quantity"
      sortable="custom"
      width="100"
      align="right"
      class-name="number-cell"
      show-overflow-tooltip
      ><template #default="s"
        >{{ displayValue(s.row.quantity)
        }}<span v-if="s.row.quantity != null && s.row.quantity_unit">{{
          ' ' + unitLabel(s.row.quantity_unit)
        }}</span></template
      ></el-table-column
    >
    <el-table-column label="外寸（mm）" align="center">
      <el-table-column
        v-for="c in [
          { key: 'width_mm', label: '幅（W）' },
          { key: 'depth_mm', label: '奥行（D）' },
          { key: 'height_mm', label: '高さ（H）' }
        ]"
        :key="c.key"
        :label="c.label"
        width="88"
        align="right"
        class-name="number-cell"
        show-overflow-tooltip
        ><template #default="s">{{ displayValue(s.row[c.key]) }}</template></el-table-column
      >
    </el-table-column>
    <el-table-column
      label="重量（kg）"
      prop="weight"
      sortable="custom"
      width="120"
      align="right"
      class-name="number-cell"
      show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.weight_kg) }}</template></el-table-column
    >
    <el-table-column
      label="体積（m³）"
      prop="volume"
      sortable="custom"
      width="130"
      align="right"
      class-name="number-cell"
      show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.volume_m3) }}</template></el-table-column
    >
    <el-table-column label="コンテナ" min-width="88" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.container_text) }}</template></el-table-column
    >
    <el-table-column label="出発港" min-width="100" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.departure_port) }}</template></el-table-column
    >
    <el-table-column label="目的港" min-width="100" show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.destination_port) }}</template></el-table-column
    >
    <el-table-column
      label="運送費"
      width="104"
      align="right"
      class-name="number-cell freight-column"
      show-overflow-tooltip
      ><template #default="s">{{ displayValue(s.row.freight_amount) }}</template></el-table-column
    >
    <el-table-column label="操作" width="72" fixed="right" align="center"
      ><template #default="s"
        ><el-button size="small" @click="$emit('detail', s.row)">詳細</el-button></template
      ></el-table-column
    >
  </el-table>
</template>
<style scoped>
.packing-results {
  font-size: clamp(0.8125rem, 0.78rem + 0.08vw, 0.875rem);
  color: var(--app-text);
  --el-table-border-color: #e6e9ef;
  --el-table-row-hover-bg-color: #eef3fa;
}
.packing-results :deep(.el-table__cell) {
  padding: 6px 0;
}
.packing-results :deep(.cell) {
  padding: 0 8px;
  line-height: 1.5;
}
.packing-results :deep(th.el-table__cell) {
  font-weight: 600;
}
.packing-results :deep(th .cell) {
  white-space: normal;
  word-break: keep-all;
  overflow-wrap: normal;
  line-height: 1.5;
}
.packing-results :deep(td.el-table__cell) {
  border-right-color: transparent;
}
.packing-results :deep(.el-table__row--striped td.el-table__cell) {
  background: #fafbfc;
}
.packing-results :deep(.number-cell .cell) {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.packing-results :deep(.el-button--small) {
  min-height: 28px;
  height: auto;
  padding: 4px 9px;
  font-size: 0.8125rem;
  border-color: #d8e1ee;
  color: var(--app-primary);
}
.contract-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
