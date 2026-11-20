<script setup lang="ts">
import ManagementSearchCard from '../components/ManagementSearchCard.vue';
import DetailPageActions from '../components/DetailPageActions.vue';
import TableHorizontalScroll from '../components/TableHorizontalScroll.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessage, ElMessageBox, type TableInstance } from 'element-plus';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, query, user } from '../api/http';
import { displayValue } from '../api/display';
import RecordActions from '../components/RecordActions.vue';
import PurgeHistory from '../components/PurgeHistory.vue';
import { usePageNavigation } from '../composables/pageNavigation';
const { listTarget } = usePageNavigation(),
  route = useRoute(),
  router = useRouter();
const types = [
  { value: 'all', label: 'すべてのデータ' },
  { value: 'exports', label: '輸出管理データ（すべて）' },
  { value: 'source', label: 'パッキングリスト' },
  { value: 'invoice-source', label: 'インボイス' },
  { value: 'registration', label: '手入力データ' },
  { value: 'deadline', label: '5年間監視データ' }
];
const labels: Record<string, string> = {
  source: 'パッキングリスト',
  'invoice-source': 'インボイス',
  registration: '手入力',
  deadline: '5年間監視'
};
const canWrite = computed(() => user.value?.roles.includes('ROLE_ADMIN')),
  rows = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  keyword = ref(''),
  type = ref('all'),
  busy = ref(false),
  failure = ref(''),
  appliedKeyword = ref('');
let sequence = 0;
const tableRef = ref<TableInstance>(),
  selected = ref<any[]>([]);
const purging = ref(false),
  historyRevision = ref(0);
let lastRowToggle: { key: string; selected: boolean; at: number } | null = null;
function selectionChanged(value: any[]) {
  selected.value = value;
}
function clearSelection() {
  if (!canWrite.value || busy.value || purging.value) return;
  lastRowToggle = null;
  tableRef.value?.clearSelection();
  selected.value = [];
}
function rowKey(row: any) {
  return row.kind + ':' + row.id;
}
function rowSelected(row: any) {
  return selected.value.some(item => rowKey(item) === rowKey(row));
}
function rowClass({ row }: { row: any }) {
  return [
    rowSelected(row) ? 'deleted-selected-row' : '',
    canWrite.value && !busy.value && !purging.value ? 'deleted-clickable-row' : ''
  ]
    .filter(Boolean)
    .join(' ');
}
function toggleRow(row: any, column: any, event: MouseEvent) {
  if (
    !canWrite.value ||
    busy.value ||
    purging.value ||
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
      'button,a,input,textarea,select,label,[role="button"],[role="checkbox"],[contenteditable]:not([contenteditable="false"]),.el-checkbox,.deleted-actions'
    )
  )
    return;
  const text = window.getSelection(),
    element = target.closest('tr');
  if (text && !text.isCollapsed && text.rangeCount && element && text.getRangeAt(0).intersectsNode(element)) {
    // A double-click selecting a word must also undo its preceding single-click.
    if (event.detail > 1 && lastRowToggle?.key === rowKey(row) && performance.now() - lastRowToggle.at < 600)
      tableRef.value?.toggleRowSelection(row, lastRowToggle.selected);
    return;
  }
  const checked = rowSelected(row);
  lastRowToggle = { key: rowKey(row), selected: checked, at: performance.now() };
  tableRef.value?.toggleRowSelection(row, !checked);
}
async function purgeSelected() {
  if (!canWrite.value || busy.value || purging.value || !selected.value.length) return;
  const targets = selected.value.map(row => ({ ...row }));
  purging.value = true;
  failure.value = '';
  try {
    await ElMessageBox.confirm(`選択した ${targets.length} 件を確認してください。`, '選択データの確認', {
      customClass: 'record-confirm-dialog',
      confirmButtonText: '次へ',
      cancelButtonText: 'キャンセル',
      type: 'warning',
      closeOnClickModal: false
    });
    await ElMessageBox.confirm(
      `${targets.length} 件を完全削除します。復元できません。原Excel・取込履歴・操作履歴は保持されます。`,
      '完全削除の最終確認',
      {
        customClass: 'record-confirm-dialog',
        confirmButtonText: '完全削除する',
        cancelButtonText: 'キャンセル',
        type: 'warning',
        confirmButtonClass: 'el-button--danger',
        closeOnClickModal: false
      }
    );
    const result = await api<{ deletedCount: number }>('/business-records/purge', {
      method: 'POST',
      body: JSON.stringify({
        records: targets.map(row => ({ kind: row.kind, id: row.id, version: row.version })),
        confirmation: '完全削除'
      })
    });
    ElMessage.success(`${result.deletedCount} 件を完全削除しました`);
    historyRevision.value++;
    await load();
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') {
      failure.value = errorMessage(e);
      ElMessage.error(failure.value);
    }
  } finally {
    purging.value = false;
  }
}
onBeforeUnmount(() => {
  if (purging.value) ElMessageBox.close();
});
const emptyText = computed(() =>
  appliedKeyword.value ? '検索条件に一致する削除済みデータはありません' : 'この区分の削除済みデータはありません'
);
async function load() {
  if (!canWrite.value) return;
  const current = ++sequence;
  busy.value = true;
  failure.value = '';
  lastRowToggle = null;
  selected.value = [];
  tableRef.value?.clearSelection();
  try {
    const result = await api<any>(
      '/business-records/deleted?' + query({ keyword: appliedKeyword.value, type: type.value, page: page.value - 1 })
    );
    if (current !== sequence) return;
    const last = Math.max(1, Math.ceil(result.total / 20));
    if (page.value > last) {
      await navigate({ page: last, keyword: appliedKeyword.value });
      return;
    }
    rows.value = result.rows;
    total.value = result.total;
  } catch (e) {
    if (current === sequence) {
      failure.value = errorMessage(e);
      rows.value = [];
      total.value = 0;
    }
  } finally {
    if (current === sequence) busy.value = false;
  }
}
function readRoute() {
  const selected = String(route.query.type || '');
  type.value = types.some(t => t.value === selected)
    ? selected
    : route.query.scope === 'monitor'
      ? 'deadline'
      : route.query.scope === 'exports'
        ? 'exports'
        : 'all';
  keyword.value = typeof route.query.keyword === 'string' ? route.query.keyword.slice(0, 200) : '';
  appliedKeyword.value = keyword.value;
  page.value =
    typeof route.query.page === 'string' && /^[1-9][0-9]{0,7}$/.test(route.query.page) ? Number(route.query.page) : 1;
  void load();
}
async function navigate(change: { page?: number; type?: string; keyword?: string } = {}) {
  const next = {
    ...route.query,
    type: change.type ?? type.value,
    keyword: change.keyword ?? keyword.value.trim(),
    page: String(change.page ?? 1)
  };
  if (JSON.stringify(next) === JSON.stringify(route.query)) await load();
  else await router.replace({ path: route.path, query: next });
}
function clearSearch() {
  if (purging.value) return;
  keyword.value = '';
  type.value = 'all';
  void navigate({ page: 1, type: 'all', keyword: '' });
}
function formatDate(value: unknown) {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(date);
}
function changePage(value: number) {
  void navigate({ page: value, keyword: appliedKeyword.value });
}
function openDetail(row: any) {
  void router.push({
    path: row.kind === 'deadline' ? `/monitor/${row.id}` : `/exports/results/${row.kind}/${row.id}`,
    query: { returnTo: route.fullPath }
  });
}
watch(
  () => route.fullPath,
  () => {
    if (purging.value) ElMessageBox.close();
    if (['/exports/deleted', '/admin/deleted'].includes(route.path)) readRoute();
  },
  { immediate: true }
);
</script>
<template>
  <el-alert
    v-if="!canWrite"
    title="削除済みデータの確認・復元には管理者権限が必要です。"
    type="info"
    :closable="false"
  />
  <template v-else>
    <DetailPageActions
      ><el-button :disabled="purging" @click="router.push(route.path === '/admin/deleted' ? '/home' : listTarget())">{{
        route.path === '/admin/deleted' ? 'ホームに戻る' : '一覧に戻る'
      }}</el-button></DetailPageActions
    >
    <ManagementSearchCard layout="deleted">
      <el-form
        class="deleted-search management-search-fields"
        label-position="top"
        :disabled="purging"
        @submit.prevent="!purging && navigate({ page: 1 })"
      >
        <el-form-item label="データ区分" for="deleted-type"
          ><el-select id="deleted-type" v-model="type" aria-label="データ区分" @change="navigate({ page: 1, type })"
            ><el-option
              v-for="option in types"
              :key="option.value"
              :label="option.label"
              :value="option.value" /></el-select
        ></el-form-item>
        <el-form-item label="契約番号・設備／商品名" for="deleted-keyword"
          ><el-input
            id="deleted-keyword"
            v-model="keyword"
            aria-label="削除済みデータの検索"
            placeholder="キーワードを入力"
            maxlength="200"
            clearable
        /></el-form-item>
        <div class="management-search-actions">
          <el-button native-type="button" @click="clearSearch">クリア</el-button
          ><el-button type="primary" native-type="submit" :loading="busy">検索</el-button>
        </div>
      </el-form>
    </ManagementSearchCard>
    <section class="panel deleted-records">
      <div class="panel-body">
        <el-alert v-if="failure" :title="failure" type="error" :closable="false" class="deleted-error" />
        <div class="output-toolbar deleted-result-toolbar">
          <div class="deleted-selection-info">
            <span class="deleted-summary" aria-live="polite"
              ><template v-if="busy">検索中…</template
              ><template v-else
                >検索結果 {{ total }} 件<span v-if="selected.length"> · 選択中 {{ selected.length }} 件</span></template
              ></span
            ><el-button v-if="selected.length" text :disabled="busy || purging" @click="clearSelection"
              >選択解除</el-button
            >
          </div>
          <el-button
            type="danger"
            plain
            :disabled="busy || purging || !selected.length"
            :loading="purging"
            @click="purgeSelected"
            >選択したデータを完全削除</el-button
          >
        </div>
        <TableHorizontalScroll class="business-table-wrap"
          ><el-table
            ref="tableRef"
            :data="rows"
            :row-key="rowKey"
            :row-class-name="rowClass"
            v-loading="busy"
            border
            scrollbar-always-on
            :empty-text="emptyText"
            @selection-change="selectionChanged"
            @row-click="toggleRow"
          >
            <el-table-column type="selection" width="48" fixed="left" :selectable="() => !busy && !purging" />
            <el-table-column label="区分" min-width="155"
              ><template #default="s">{{ labels[s.row.kind] }}</template></el-table-column
            >
            <el-table-column label="契約番号" min-width="150"
              ><template #default="s">{{ displayValue(s.row.contract_no) }}</template></el-table-column
            >
            <el-table-column label="設備・商品名" min-width="240" show-overflow-tooltip
              ><template #default="s">{{ displayValue(s.row.equipment_name) }}</template></el-table-column
            >
            <el-table-column label="削除日時" min-width="175"
              ><template #default="s">{{ formatDate(s.row.deleted_at) }}</template></el-table-column
            >
            <el-table-column prop="deleted_by" label="削除者" min-width="130" />
            <el-table-column label="操作" width="180" fixed="right"
              ><template #default="s"
                ><div class="deleted-actions">
                  <el-button :disabled="purging" @click="openDetail(s.row)">詳細</el-button
                  ><RecordActions
                    :kind="s.row.kind"
                    :id="s.row.id"
                    :version="s.row.version"
                    :disabled="purging"
                    deleted
                    @changed="load"
                  /></div></template
            ></el-table-column> </el-table
        ></TableHorizontalScroll>
        <div class="deleted-footer">
          <el-button v-if="failure" :disabled="purging" @click="load">再試行</el-button
          ><el-pagination
            :disabled="purging"
            :current-page="page"
            :total="total"
            :page-size="20"
            :pager-count="5"
            layout="total,prev,pager,next"
            @current-change="changePage"
          />
        </div>
      </div>
    </section>
    <div :inert="purging"><PurgeHistory :type="type" :keyword="appliedKeyword" :revision="historyRevision" /></div>
  </template>
</template>
<style scoped>
.deleted-page-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 16px;
}
.deleted-summary {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: center;
  margin-bottom: 12px;
  font-size: var(--text-sm);
  color: var(--app-secondary);
}
.deleted-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.deleted-actions :deep(.el-button) {
  min-height: 30px;
  padding: 5px 10px;
  margin: 0;
}
.deleted-error {
  margin-bottom: 16px;
}
.deleted-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  align-items: center;
  margin-top: 18px;
  flex-wrap: wrap;
}
.deleted-footer .el-pagination {
  margin: 0;
  max-width: 100%;
}
@media (max-width: 640px) {
  .deleted-records .panel-body {
    padding: 14px;
  }
  .deleted-footer :deep(.el-pagination__total) {
    margin-right: 8px;
  }
}
</style>

<style scoped>
.deleted-records :deep(.deleted-clickable-row > td) {
  cursor: pointer;
}
.deleted-records :deep(.deleted-clickable-row > td:last-child) {
  cursor: default;
}
.deleted-records :deep(.deleted-selected-row > td.el-table__cell) {
  background: #eaf2fd !important;
}
.deleted-records :deep(.deleted-selected-row:hover > td.el-table__cell) {
  background: #e1ecfc !important;
}
</style>
<style scoped>
.bulk-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.bulk-actions > span {
  font-size: 0.8125rem;
  color: var(--app-secondary);
}
.bulk-actions > .el-button {
  margin-left: auto;
}
@media (max-width: 640px) {
  .bulk-actions > .el-button {
    max-width: 100%;
    font-size: 0.8125rem;
  }
}
</style>

<style scoped>
.deleted-summary {
  display: inline;
  font-size: var(--text-sm);
  color: var(--app-secondary);
  margin: 0;
}
.deleted-records :deep(.output-toolbar) {
  margin-bottom: 12px;
  gap: 8px 12px;
}
</style>

<style scoped>
.deleted-result-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 12px;
  min-height: 32px;
}
.deleted-result-toolbar > .el-button {
  margin-left: auto;
}
.deleted-selection-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.deleted-selection-info > .el-button {
  margin: 0;
  padding: 4px 6px;
  min-height: 30px;
  font-size: 0.8125rem;
}
@media (max-width: 640px) {
  .deleted-result-toolbar > .el-button {
    max-width: 100%;
    font-size: 0.8125rem;
  }
}
</style>
