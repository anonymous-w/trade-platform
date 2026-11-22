<script setup lang="ts">
import type { ExportRow, ExportSearch } from '../api/types';
import TableHorizontalScroll from '../components/TableHorizontalScroll.vue';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import DeletedRecordsLink from '../components/DeletedRecordsLink.vue';
import PackingResultsTable from '../components/PackingResultsTable.vue';
import InvoiceResultsTable from '../components/InvoiceResultsTable.vue';
import InvoiceResultSummary, { type InvoiceSummary } from '../components/InvoiceResultSummary.vue';
import SearchOutput from '../components/SearchOutput.vue';
import { packingOutput, invoiceOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { useMobileSearchToggle } from '../composables/mobileSearchToggle';
import { queryOrder, queryPage, queryText, sameQuery, type SortOrder } from '../composables/listQuery';
import SearchCardHeading from '../components/SearchCardHeading.vue';
import ExportCards from '../components/ExportCards.vue';
import ListViewSwitch from '../components/ListViewSwitch.vue';
import { useListView } from '../composables/listView';
type ListType = 'invoice' | 'packing';
type Conditions = { contract: string; equipment: string; model: string; manufacturer: string };
const route = useRoute(),
  router = useRouter();
const LIST_PATH = '/exports';
const FIELDS = ['contract', 'equipment', 'model', 'manufacturer'] as const;
// Sort keys the backend accepts for each list (BusinessExportController.sortExpression).
const SORTS: Record<ListType, string[]> = {
  invoice: ['contract', 'equipment', 'model', 'manufacturer', 'quantity', 'amount'],
  packing: ['contract', 'equipment', 'model', 'quantity', 'weight', 'volume']
};
const DEFAULT_SORT = 'contract';
const empty = (): Conditions => ({ contract: '', equipment: '', model: '', manufacturer: '' });
const readType = (): ListType =>
  route.query.type === 'packing' || (route.query.type == null && route.query.source === 'packing')
    ? 'packing'
    : 'invoice';
const readSource = () => (route.query.source === readType() ? String(route.query.source) : undefined);
const readBatch = () =>
  readSource() && typeof route.query.batch === 'string' && /^[1-9][0-9]*$/.test(route.query.batch)
    ? route.query.batch
    : undefined;
const readConditions = (): Conditions => {
  const values = empty();
  for (const key of FIELDS) values[key] = queryText(route.query, key);
  return values;
};
const readSort = (listType: ListType) => {
  const value = queryText(route.query, 'sort');
  return SORTS[listType].includes(value) ? value : DEFAULT_SORT;
};
const type = ref<ListType>(readType());
const form = reactive(readConditions()),
  applied = reactive({ ...form });
const scopeSource = ref(readSource()),
  scopeBatch = ref(readBatch()),
  scopeLabel = computed(() => (scopeSource.value === 'invoice' ? 'インボイス取込分' : 'パッキングリスト取込分'));
const rows = ref<ExportRow[]>([]),
  total = ref(0),
  page = ref(queryPage(route.query)),
  sortKey = ref(readSort(type.value)),
  sortOrder = ref<SortOrder>(queryOrder(route.query)),
  busy = ref(false),
  failure = ref('');
const summaries = ref<InvoiceSummary[]>([]);
const { mobile: searchMobile, open: searchOpen, toggle: toggleSearch, afterSearch } = useMobileSearchToggle();
const activeFilters = computed(() => ({
  ...applied,
  manufacturer: type.value === 'invoice' ? applied.manufacturer : undefined
}));
const activeCount = computed(
  () => Object.values(activeFilters.value).filter(value => typeof value === 'string' && value.trim()).length
);
const sortFilters = computed((): Record<string, string> =>
  sortKey.value === DEFAULT_SORT && sortOrder.value === 'asc' ? {} : { sort: sortKey.value, order: sortOrder.value }
);
const { phone: listPhone, view: listView, setView } = useListView('exports');
let sequence = 0;
async function load() {
  const current = ++sequence;
  busy.value = true;
  failure.value = '';
  summaries.value = [];
  try {
    const data = await api<ExportSearch>(
      '/business-exports?' +
        query({
          ...activeFilters.value,
          ...sortFilters.value,
          type: type.value,
          page: page.value - 1,
          size: 20,
          source: scopeSource.value,
          batch: scopeBatch.value
        })
    );
    if (current === sequence) {
      rows.value = data.rows;
      total.value = data.total;
      summaries.value = data.summaries || [];
    }
  } catch (e) {
    if (current === sequence) {
      rows.value = [];
      total.value = 0;
      summaries.value = [];
      failure.value = errorMessage(e);
      ElMessage.error(failure.value);
    }
  } finally {
    if (current === sequence) busy.value = false;
  }
}
/** The URL form of the list that is currently shown. */
function listQuery(): Record<string, string | undefined> {
  const q: Record<string, string | undefined> = {
    type: type.value,
    source: scopeSource.value,
    batch: scopeBatch.value
  };
  for (const key of FIELDS) q[key] = applied[key].trim() || undefined;
  if (page.value > 1) q.page = String(page.value);
  return { ...q, ...sortFilters.value };
}
function writeUrl() {
  if (route.path !== LIST_PATH) return;
  const next = listQuery();
  if (!sameQuery(next, route.query)) void router.replace({ path: route.path, query: next });
}
function search() {
  Object.assign(applied, form);
  page.value = 1;
  writeUrl();
  void load();
}
function changePage() {
  writeUrl();
  void load();
}
function changeSort(key: string, order: SortOrder | null) {
  sortKey.value = order && SORTS[type.value].includes(key) ? key : DEFAULT_SORT;
  sortOrder.value = order || 'asc';
  page.value = 1;
  writeUrl();
  void load();
}
function clearScope() {
  scopeSource.value = undefined;
  scopeBatch.value = undefined;
  page.value = 1;
  writeUrl();
  void load();
}
function clear() {
  Object.assign(form, empty());
  scopeSource.value = undefined;
  scopeBatch.value = undefined;
  search();
}
function switchType() {
  if (route.path !== LIST_PATH) return;
  if (scopeSource.value && scopeSource.value !== type.value) {
    scopeSource.value = undefined;
    scopeBatch.value = undefined;
  }
  if (!SORTS[type.value].includes(sortKey.value)) {
    sortKey.value = DEFAULT_SORT;
    sortOrder.value = 'asc';
  }
  page.value = 1;
  rows.value = [];
  total.value = 0;
  writeUrl();
  void load();
}
// Back/forward, shared links and links from other pages: adopt the list described by the URL.
// A bare /exports (menu link) keeps the list that is already shown and restores its URL.
watch(
  () => route.fullPath,
  () => {
    if (route.path !== LIST_PATH) return;
    if (!Object.keys(route.query).length) {
      writeUrl();
      return;
    }
    if (sameQuery(listQuery(), route.query)) return;
    type.value = readType();
    scopeSource.value = readSource();
    scopeBatch.value = readBatch();
    Object.assign(form, readConditions());
    Object.assign(applied, form);
    page.value = queryPage(route.query);
    sortKey.value = readSort(type.value);
    sortOrder.value = queryOrder(route.query);
    rows.value = [];
    total.value = 0;
    void load();
  }
);
function detail(row: ExportRow) {
  void router.push('/exports/results/' + row.kind + '/' + row.record_id);
}
useCachedQuery(load);
</script>
<template>
  <DeletedRecordsLink scope="exports" />
  <section class="panel export-search">
    <SearchCardHeading
      :mobile="searchMobile"
      :open="searchOpen"
      :active-count="activeCount"
      controls="export-search-body"
      @toggle="toggleSearch"
    />
    <div v-show="searchOpen" id="export-search-body" class="panel-body">
      <el-form
        label-position="top"
        @submit.prevent="
          search();
          afterSearch();
        "
      >
        <div class="search-layout">
          <div class="export-search-grid">
            <el-form-item label="契約番号" for="export-contract"
              ><el-input
                id="export-contract"
                v-model="form.contract"
                maxlength="200"
                placeholder="契約番号（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="設備名称" for="export-equipment"
              ><el-input
                id="export-equipment"
                v-model="form.equipment"
                maxlength="200"
                placeholder="設備名称（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="型番" for="export-model"
              ><el-input
                id="export-model"
                v-model="form.model"
                maxlength="200"
                placeholder="型番（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="メーカー" for="export-manufacturer"
              ><el-input
                id="export-manufacturer"
                v-model="form.manufacturer"
                :disabled="type === 'packing'"
                maxlength="200"
                placeholder="メーカー（部分一致）"
                clearable
            /></el-form-item>
          </div>
          <div class="actions search-actions">
            <el-button native-type="button" @click="clear">クリア</el-button
            ><el-button type="primary" native-type="submit" :loading="busy">検索</el-button>
          </div>
        </div>
      </el-form>
    </div>
  </section>
  <section class="panel result-panel">
    <div class="panel-body">
      <div v-if="scopeSource" class="batch-scope">
        <el-tag closable @close="clearScope"
          >{{ scopeLabel }}{{ scopeBatch ? '（No.' + scopeBatch + '）' : '' }}</el-tag
        >
      </div>
      <div class="result-toolbar">
        <el-tabs v-model="type" class="result-view-tabs" aria-label="帳票の種類" @tab-change="switchType"
          ><el-tab-pane label="インボイス" name="invoice" /><el-tab-pane
            label="パッキングリスト"
            name="packing" /></el-tabs
        ><span class="result-count" aria-live="polite"
          ><span v-if="busy" class="result-loading">読込中<span aria-hidden="true">…</span></span
          ><template v-else
            ><strong>{{ total }}</strong> 行</template
          ></span
        >
      </div>
      <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
      <div v-if="listPhone" class="list-view-bar">
        <ListViewSwitch :model-value="listView" @update:model-value="setView" />
      </div>
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/business-exports"
        :filters="{ ...activeFilters, ...sortFilters, type, source: scopeSource, batch: scopeBatch }"
        :id="row => `${row.kind}:${row.record_id}`"
        :fields="type === 'packing' ? packingOutput : invoiceOutput"
        :title="type === 'packing' ? 'パッキングリスト' : 'インボイス'"
        :loading="busy"
        ><ExportCards
          v-if="listView === 'card'"
          :rows="rows"
          :type="type"
          :busy="busy"
          @detail="detail"
        /><TableHorizontalScroll v-else class="business-table-wrap">
          <PackingResultsTable
            v-if="type === 'packing'"
            :rows="rows"
            :busy="busy"
            :offset="(page - 1) * 20"
            :sort-key="sortKey"
            :sort-order="sortOrder"
            @detail="detail"
            @sort="changeSort"
          />
          <InvoiceResultsTable
            v-else
            :rows="rows"
            :busy="busy"
            :offset="(page - 1) * 20"
            :sort-key="sortKey"
            :sort-order="sortOrder"
            @detail="detail"
            @sort="changeSort"
          />
        </TableHorizontalScroll>
      </SearchOutput>
      <div class="result-footer">
        <div class="business-pagination">
          <el-pagination
            :pager-count="5"
            v-model:current-page="page"
            :page-size="20"
            :total="total"
            layout="total,prev,pager,next"
            @current-change="changePage"
          />
        </div>
      </div>
      <InvoiceResultSummary v-if="type === 'invoice' && !busy" :rows="summaries" />
      <el-button v-if="failure" @click="load">再試行</el-button>
    </div>
  </section>
</template>
<style scoped>
.export-search,
.result-panel {
  font-family: var(--app-font);
  font-size: var(--text-sm);
}
.export-search .panel-heading {
  background: var(--app-surface);
  border-bottom: 1px solid var(--app-divider);
}
.export-search h2 {
  margin: 0;
  line-height: 1.5;
  color: var(--app-brand);
}
.export-search-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.export-search-grid .el-form-item {
  min-width: 0;
  margin-bottom: 0;
}
.export-search :deep(.el-form-item__label) {
  font-family: inherit;
  line-height: 1.5;
  height: auto;
  margin-bottom: 6px;
  padding: 0;
}
.export-search :deep(.el-input__wrapper) {
  border-radius: 8px;
  min-height: 40px;
  padding: 0 10px;
  background: #fcfdff;
}
.export-search :deep(.el-input__inner) {
  font-family: inherit;
  font-size: 0.875rem;
}
.export-search :deep(.el-input.is-disabled .el-input__wrapper) {
  background: #edf0f4;
  box-shadow: 0 0 0 1px #e1e5eb inset;
  cursor: not-allowed;
}
.export-search :deep(.el-input.is-disabled .el-input__inner) {
  color: #9aa4b3;
  -webkit-text-fill-color: #9aa4b3;
}
.search-actions {
  justify-content: flex-end;
}
.search-actions .el-button {
  min-width: 80px;
  font-family: inherit;
  font-size: 0.875rem;
}
.result-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--app-border);
}
.result-count {
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}
.result-count strong {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--app-text);
  margin-right: 4px;
}
.result-view-tabs {
  min-width: 0;
  flex: 1;
}
.result-view-tabs :deep(.el-tabs__header) {
  margin: 0;
}
.result-view-tabs :deep(.el-tabs__nav-wrap::after) {
  display: none;
}
.result-view-tabs :deep(.el-tabs__active-bar) {
  height: 2px;
  background: var(--app-brand);
}
.result-view-tabs :deep(.el-tabs__nav) {
  display: flex;
  width: max-content;
  gap: 28px;
  float: none;
}
.result-view-tabs :deep(.el-tabs__item) {
  padding: 0 !important;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--app-muted);
  font-weight: 400;
  line-height: 1.5;
  white-space: nowrap;
}
.result-view-tabs :deep(.el-tabs__item:hover) {
  color: var(--app-brand);
}
.result-view-tabs :deep(.el-tabs__item.is-active) {
  color: var(--app-brand);
  font-weight: 600;
}
.business-table-wrap :deep(.el-table__header th) {
  font-weight: 600;
}
.business-table-wrap :deep(.el-table__header .cell) {
  word-break: normal;
  line-height: 1.5;
}
.result-footer {
  display: flex;
  justify-content: flex-end;
  align-items: flex-end;
  gap: 12px;
  margin-top: 14px;
}
.result-footer .business-pagination {
  margin-top: 0;
  flex-shrink: 0;
}
@media (min-width: 1280px) {
  .export-search-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1100px) {
  .result-footer {
    flex-direction: column;
  }
}
@media (max-width: 640px) {
  .export-search-grid {
    grid-template-columns: 1fr;
  }
  .result-view-tabs :deep(.el-tabs__nav) {
    gap: 16px;
  }
  .result-footer .business-pagination {
    max-width: 100%;
    flex-shrink: 1;
  }
}

.export-search .panel-heading {
  padding: 14px 20px;
}
.export-search .panel-body,
.result-panel .panel-body {
  padding: 20px;
}
.export-search h2 {
  font-size: var(--text-base);
  font-weight: 600;
}
.export-search-grid {
  gap: 16px 20px;
}
.export-search :deep(.el-form-item__label) {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--app-secondary);
}
.search-actions {
  margin-top: 18px;
  gap: 10px;
}
.search-actions .el-button {
  min-height: 38px;
  border-radius: 8px;
}
.result-toolbar {
  gap: 16px;
  margin-bottom: 18px;
}
.result-count {
  min-width: 58px;
  text-align: right;
  color: var(--app-secondary);
}
.batch-scope {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-bottom: 14px;
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
.batch-scope .el-tag {
  max-width: 100%;
  height: auto;
  white-space: normal;
  padding: 5px 8px;
}
.result-loading {
  font-size: 0.8125rem;
  color: var(--app-primary);
}
.result-view-tabs :deep(.el-tabs__item) {
  height: 46px;
  font-size: 0.875rem;
  font-family: var(--app-font);
}
.business-table-wrap :deep(.el-table__header th) {
  background: #f5f7fa;
  color: var(--app-secondary);
}
.business-table-wrap :deep(.el-table__header tr:nth-child(2) th) {
  background: #fafbfc;
}
@media (max-width: 640px) {
  .export-search .panel-heading {
    padding: 12px 14px;
  }
  .export-search .panel-body,
  .result-panel .panel-body {
    padding: 14px;
  }
  .result-view-tabs :deep(.el-tabs__item) {
    font-size: 0.8125rem;
  }
  .result-toolbar {
    gap: 8px;
  }
  .result-count {
    min-width: 48px;
  }
  .search-actions {
    margin-top: 16px;
  }
}

/* Wide screens: conditions and buttons share one row; narrower screens keep the buttons below. */
.search-layout {
  display: grid;
  gap: 18px;
}
.search-layout .search-actions {
  margin-top: 0;
}
@media (min-width: 1280px) {
  .search-layout {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 20px;
  }
  .search-layout .search-actions {
    min-height: 40px;
    align-items: center;
  }
}
@media (max-width: 640px) {
  .search-layout {
    gap: 16px;
  }
  .export-search .search-card-heading {
    padding: 10px 14px;
  }
}
</style>
