<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue';
import { ElMessage, type TableInstance } from 'element-plus';
import { api, errorMessage, query } from '../api/http';
import { outputSelectionKey, outputCsv, type OutputField, type TableColumn } from '../searchOutput';
import type { DataRow, Paged } from '../api/types';
const props = defineProps<{
  rows: DataRow[];
  total: number;
  endpoint: string;
  filters: Record<string, unknown>;
  id: (row: DataRow) => string;
  fields: OutputField[];
  title: string;
  loading?: boolean;
  externalTable?: TableInstance | null;
  hideOutput?: boolean;
}>();
const table = shallowRef<TableInstance | null>(null),
  chosen = ref(new Set<string>()),
  excluded = ref(new Set<string>()),
  all = ref(false),
  busy = ref(false),
  progress = ref(0);
let abort: AbortController | undefined;
const count = computed(() => (all.value ? Math.max(0, props.total - excluded.value.size) : chosen.value.size));
let lastRowToggle: { key: string; selected: boolean; at: number } | null = null;
function selected(row: DataRow) {
  const key = props.id(row);
  return all.value ? !excluded.value.has(key) : chosen.value.has(key);
}
function choose(row: DataRow, value: boolean) {
  const key = props.id(row);
  if (all.value) {
    value ? excluded.value.delete(key) : excluded.value.add(key);
  } else {
    value ? chosen.value.add(key) : chosen.value.delete(key);
  }
}
function setRow(row: DataRow, value: boolean) {
  choose(row, value);
  table.value?.toggleRowSelection(row, value);
}
function rowClass({ row }: { row: DataRow }) {
  return [selected(row) ? 'output-selected-row' : '', !busy.value && !props.loading ? 'output-clickable-row' : '']
    .filter(Boolean)
    .join(' ');
}
function onRowClick(row: DataRow, column: TableColumn | undefined, event: MouseEvent) {
  if (
    busy.value ||
    props.loading ||
    event.defaultPrevented ||
    event.button !== 0 ||
    column?.type === 'selection' ||
    column?.label === '操作'
  )
    return;
  const target = event.target instanceof Element ? event.target : null;
  if (
    !target ||
    target.closest(
      'button,a,input,textarea,select,label,[role="button"],[role="checkbox"],[contenteditable]:not([contenteditable="false"]),.el-checkbox'
    )
  )
    return;
  const text = window.getSelection(),
    element = target.closest('tr');
  if (text && !text.isCollapsed && text.rangeCount && element && text.getRangeAt(0).intersectsNode(element)) {
    if (event.detail > 1 && lastRowToggle?.key === props.id(row) && performance.now() - lastRowToggle.at < 600)
      setRow(row, lastRowToggle.selected);
    return;
  }
  const checked = selected(row);
  lastRowToggle = { key: props.id(row), selected: checked, at: performance.now() };
  setRow(row, !checked);
}
async function sync() {
  await nextTick();
  table.value?.clearSelection();
  for (const row of props.rows) if (selected(row)) table.value?.toggleRowSelection(row, true);
}
const selection = {
  setTable: (value: TableInstance | null) => {
    if (table.value === value) return;
    table.value = value;
    if (value) void sync();
  },
  rowKey: (row: DataRow) => props.id(row),
  isSelected: (row: DataRow) => selected(row),
  toggle: (row: DataRow) => setRow(row, !selected(row)),
  onRowClick,
  rowClass,
  onSelect: (rows: DataRow[], row: DataRow) =>
    choose(
      row,
      rows.some(item => props.id(item) === props.id(row))
    ),
  onSelectAll: (rows: DataRow[]) => {
    const keys = new Set(rows.map(props.id));
    for (const row of props.rows) choose(row, keys.has(props.id(row)));
  }
};
watch(
  () => props.externalTable,
  value => {
    if (value) selection.setTable(value);
  },
  { flush: 'post' }
);
provide(outputSelectionKey, selection);
function clear() {
  lastRowToggle = null;
  all.value = false;
  chosen.value.clear();
  excluded.value.clear();
  void sync();
}
function selectAll() {
  all.value = true;
  chosen.value.clear();
  excluded.value.clear();
  void sync();
}
watch(
  () => props.rows,
  () => {
    lastRowToggle = null;
    void sync();
  },
  { flush: 'post' }
);
watch(
  () => props.total,
  () => {
    if (count.value) clear();
  }
);
watch(
  () => JSON.stringify([props.endpoint, props.filters, props.title]),
  () => {
    abort?.abort();
    clear();
  }
);
onBeforeUnmount(() => abort?.abort());
async function output(print = false) {
  if (props.hideOutput || busy.value || props.loading || !count.value) return;
  const printWindow = print ? window.open('about:blank', '_blank') : null;
  if (print && !printWindow) {
    ElMessage.error('印刷画面を開けません。ポップアップを許可してください。');
    return;
  }
  if (printWindow) {
    printWindow.opener = null;
    printWindow.document.title = props.title;
    printWindow.document.body.textContent = '印刷データを準備しています…';
  }
  const filters = { ...props.filters },
    fields = [...props.fields],
    title = props.title,
    expected = props.total,
    allMode = all.value,
    keys = new Set(chosen.value),
    omit = new Set(excluded.value),
    id = props.id,
    endpoint = props.endpoint;
  busy.value = true;
  progress.value = 0;
  abort = new AbortController();
  try {
    const rows: DataRow[] = [],
      seen = new Set<string>();
    let fetched = 0,
      page = 0;
    do {
      const data = await api<Paged<DataRow>>(endpoint + '?' + query({ ...filters, page, size: 100 }), {
        headers: { 'X-Export-Values': 'text' },
        signal: abort.signal
      });
      if (data.total !== expected || !Array.isArray(data.rows) || (!data.rows.length && fetched < expected))
        throw new Error('検索結果が変更されました。再検索してから出力してください。');
      for (const row of data.rows) {
        const key = id(row);
        if (seen.has(key)) throw new Error('検索結果が変更されました。再検索してください。');
        seen.add(key);
        if (allMode ? !omit.has(key) : keys.has(key)) rows.push(row);
      }
      fetched += data.rows.length;
      progress.value = fetched;
      page++;
    } while (fetched < expected);
    if (!rows.length || (!allMode && rows.length !== keys.size))
      throw new Error('選択したデータが変更されています。再検索してください。');
    if (printWindow) {
      const doc = printWindow.document;
      doc.documentElement.lang = 'ja';
      doc.head.replaceChildren();
      doc.body.replaceChildren();
      const style = doc.createElement('style');
      const columns = fields.filter(field => !field.printNote),
        notes = fields.filter(field => field.printNote),
        text = (row: DataRow, field: OutputField) => (field.value ? field.value(row) : row[field.key]);
      style.textContent = `@page{size:${columns.length > 12 ? 'A3' : 'A4'} landscape;margin:10mm}body{font-family:"Yu Gothic","Meiryo",sans-serif;color:#192d41;font-size:9px}h1{font-size:17px;margin:0 0 8px}p{font-size:10px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #bcc6cf;padding:5px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#edf1f5}thead{display:table-header-group}tr{break-inside:avoid}button{margin-bottom:10px;padding:8px 18px}.print-notes{margin-top:14px}.print-notes h2{font-size:1.1em;margin:0 0 6px}.print-note{display:grid;grid-template-columns:9em 1fr;gap:10px;padding:5px 0;border-top:1px solid #d5dde5}.print-note:last-child{border-bottom:1px solid #d5dde5}.print-note b{font-weight:600}.print-note div{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}@media print{button{display:none}}`;
      doc.head.append(style);
      const heading = doc.createElement('h1');
      heading.textContent = title;
      doc.body.append(heading);
      const summary = doc.createElement('p');
      summary.textContent = rows.length + ' 件';
      doc.body.append(summary);
      const button = doc.createElement('button');
      button.textContent = '印刷';
      button.onclick = () => printWindow.print();
      doc.body.append(button);
      const grid = doc.createElement('table'),
        head = doc.createElement('thead'),
        tr = doc.createElement('tr');
      for (const label of ['No.', ...columns.map(field => field.label)]) {
        const th = doc.createElement('th');
        th.textContent = label;
        tr.append(th);
      }
      head.append(tr);
      grid.append(head);
      const body = doc.createElement('tbody');
      rows.forEach((row, index) => {
        const line = doc.createElement('tr');
        for (const value of [index + 1, ...columns.map(field => text(row, field))]) {
          const cell = doc.createElement('td');
          cell.textContent = value == null || value === '' ? '—' : String(value);
          line.append(cell);
        }
        body.append(line);
      });
      grid.append(body);
      doc.body.append(grid);
      // Long texts (e.g. 条件内容) run across the page below the table, keyed by the row number.
      // Notes use the table's own text size (tables in this blank print window do not inherit the 9px body size).
      const cellSize = getComputedStyle(grid.querySelector('td') || grid).fontSize;
      for (const field of notes) {
        const items = rows
          .map((row, index) => ({ row, index, value: text(row, field) }))
          .filter(item => item.value != null && String(item.value).trim() !== '');
        if (!items.length) continue;
        const section = doc.createElement('section'),
          title = doc.createElement('h2');
        section.className = 'print-notes';
        section.style.fontSize = cellSize;
        title.textContent = field.label;
        section.append(title);
        for (const item of items) {
          const note = doc.createElement('div'),
            label = doc.createElement('b'),
            value = doc.createElement('div');
          note.className = 'print-note';
          label.textContent = ['No.' + (item.index + 1), item.row.contract_no].filter(Boolean).join('　');
          value.textContent = String(item.value).trim();
          note.append(label, value);
          section.append(note);
        }
        doc.body.append(section);
      }
      await doc.fonts.ready;
      printWindow.focus();
      printWindow.print();
    } else {
      const url = URL.createObjectURL(new Blob([outputCsv(rows, fields)], { type: 'text/csv;charset=utf-8' })),
        link = document.createElement('a');
      link.href = url;
      link.download = title.replace(/[\\/:*?"<>|]/g, '_') + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    ElMessage.success(rows.length + ' 件を出力しました');
  } catch (e) {
    printWindow?.close();
    if (!(e instanceof DOMException && e.name === 'AbortError')) ElMessage.error(errorMessage(e));
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="search-output">
    <div class="output-toolbar">
      <div class="output-selection">
        <slot name="selection-summary" :count="count"
          ><span aria-live="polite">{{ count }} 件選択</span></slot
        ><el-button text :disabled="busy || loading || !total" @click="selectAll"
          >検索結果をすべて選択（{{ total }} 件）</el-button
        ><el-button v-if="count" text :disabled="busy" @click="clear">選択解除</el-button>
      </div>
      <div v-if="!hideOutput || $slots['toolbar-actions']" class="output-actions">
        <slot name="toolbar-actions" /><template v-if="!hideOutput"
          ><span v-if="busy" role="status">{{ progress }} / {{ total }} 件取得中</span
          ><el-button v-if="busy" @click="abort?.abort()">中止</el-button
          ><el-button :disabled="busy || loading || !count" @click="output(false)">CSV出力</el-button
          ><el-button :disabled="busy || loading || !count" @click="output(true)">一覧印刷</el-button></template
        >
      </div>
    </div>
    <div :inert="busy"><slot :selection="selection" /></div>
  </div>
</template>
<style scoped>
.output-toolbar,
.output-selection,
.output-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.output-toolbar {
  justify-content: space-between;
  margin-bottom: 14px;
  gap: 12px;
}
.output-selection {
  font-size: 0.8125rem;
  color: var(--app-secondary);
}
.output-selection > .el-button {
  margin-left: 0;
  padding: 4px 6px;
  min-height: 30px;
}
.output-actions {
  margin-left: auto;
}
.output-actions > .el-button {
  margin-left: 0;
}
.output-actions > span {
  font-size: 0.8125rem;
}
.search-output {
  min-width: 0;
}
@media (max-width: 640px) {
  .output-toolbar {
    align-items: flex-start;
  }
  .output-selection {
    gap: 4px;
  }
  .output-selection > .el-button {
    font-size: 0.75rem;
  }
  .output-actions {
    width: 100%;
    justify-content: flex-end;
  }
}

.search-output :deep(.output-clickable-row > td) {
  cursor: pointer;
}
.search-output :deep(.output-clickable-row > td:has(button)),
.search-output :deep(.output-clickable-row > td:has(a)) {
  cursor: default;
}
.search-output :deep(.output-selected-row > td.el-table__cell) {
  background: #eaf2fd !important;
}
.search-output :deep(.output-selected-row:hover > td.el-table__cell) {
  background: #e1ecfc !important;
}
</style>
