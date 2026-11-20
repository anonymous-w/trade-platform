<script setup lang="ts">
import { computed } from 'vue';
import { displayValue } from '../api/display';
const props = defineProps<{ source: any; sourceRow?: string | number | null }>();
const cells = computed(() =>
  Object.entries(props.source?.rawCells || {}).map(([column, value]) => ({
    cell: column + String(props.sourceRow ?? props.source?.sourceRow ?? ''),
    ...(value as any)
  }))
);
const hasFormula = computed(() => cells.value.some(cell => !!cell.formula));
const hasMergedRange = computed(() => cells.value.some(cell => !!cell.mergedRange));
</script>
<template>
  <el-collapse v-if="cells.length" class="raw-source-evidence">
    <el-collapse-item name="cells" title="Excel原資料">
      <template #title
        ><span class="source-card-icon" aria-hidden="true"
          ><svg viewBox="0 0 24 24" fill="none">
            <path
              d="M7 3h7l4 4v14H5V3h2Zm7 0v5h4M8 12h7M8 16h7"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            /></svg
        ></span>
        <h2>Excel原資料</h2></template
      >
      <div class="source-card-body">
        <el-table :data="cells" border max-height="420" scrollbar-always-on>
          <el-table-column prop="cell" label="セル" width="90" />
          <el-table-column label="Excelの値" min-width="220"
            ><template #default="s"
              ><span class="source-text">{{ displayValue(s.row.value) }}</span></template
            ></el-table-column
          >
          <el-table-column v-if="hasFormula" label="数式（再計算なし）" min-width="240"
            ><template #default="s"
              ><span class="source-formula">{{ displayValue(s.row.formula) }}</span></template
            ></el-table-column
          >
          <el-table-column v-if="hasMergedRange" label="結合範囲" min-width="140"
            ><template #default="s">{{ displayValue(s.row.mergedRange) }}</template></el-table-column
          >
        </el-table>
      </div>
    </el-collapse-item>
  </el-collapse>
</template>
<style scoped>
.raw-source-evidence {
  margin: 0 0 20px;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  overflow: hidden;
  box-shadow: 0 2px 5px #1b365004;
}
.raw-source-evidence :deep(.el-collapse-item__header) {
  height: auto;
  min-height: 64px;
  padding: 14px 20px;
  gap: 12px;
  border: 0;
  color: var(--app-brand);
  background: var(--app-surface);
  line-height: 1.5;
  transition: background-color 0.15s ease;
}
.raw-source-evidence :deep(.el-collapse-item__header:hover) {
  background: var(--app-surface-soft, #f8fafc);
}
.raw-source-evidence :deep(.el-collapse-item__header:focus-visible) {
  outline: 2px solid var(--app-primary);
  outline-offset: -3px;
}
.raw-source-evidence :deep(.el-collapse-item__title) {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.raw-source-evidence h2 {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.5;
}
.source-card-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: #f3f6fb;
  color: var(--app-primary);
}
.source-card-icon svg {
  width: 18px;
  height: 18px;
}
.raw-source-evidence :deep(.el-collapse-item__arrow) {
  margin: 0 0 0 auto;
  color: var(--app-secondary);
  font-size: 16px;
}
.raw-source-evidence :deep(.el-collapse-item__wrap) {
  border: 0;
  border-top: 1px solid var(--app-border);
  background: var(--app-surface);
}
.raw-source-evidence :deep(.el-collapse-item__content) {
  padding: 0;
}
.source-card-body {
  padding: 20px;
  min-width: 0;
}
.source-text,
.source-formula {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.source-text {
  font-variant-numeric: tabular-nums;
}
.source-formula {
  font-family: Consolas, 'SFMono-Regular', monospace;
  font-size: 0.8125rem;
}
@media (max-width: 640px) {
  .raw-source-evidence {
    border-radius: 10px;
  }
  .raw-source-evidence :deep(.el-collapse-item__header) {
    padding: 12px 14px;
    min-height: 60px;
  }
  .source-card-body {
    padding: 12px;
  }
}
</style>
