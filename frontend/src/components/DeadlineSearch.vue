<script setup lang="ts">
import TableHorizontalScroll from './TableHorizontalScroll.vue';
import SearchOutput from './SearchOutput.vue';
import { monitoringOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import DeletedRecordsLink from './DeletedRecordsLink.vue';
import { displayValue } from '../api/display';
import SourceProvenance from './SourceProvenance.vue';
import SearchCardHeading from './SearchCardHeading.vue';
import MonitorCards from './MonitorCards.vue';
import ListViewSwitch from './ListViewSwitch.vue';
import { useListView } from '../composables/listView';
import { useMobileSearchToggle } from '../composables/mobileSearchToggle';
import { queryOrder, queryPage, queryText, sameQuery, tableOrder, type SortOrder } from '../composables/listQuery';
import { daysText, deadlineLabel, deadlineTagTypes, SOON_DAYS, type DeadlineStatus } from '../deadlineStatus';
type Conditions = { contract: string; permit: string; product: string; model: string };
const router = useRouter(),
  route = useRoute();
const LIST_PATH = '/monitor';
const FIELDS = ['contract', 'permit', 'product', 'model'] as const;
// Default: most urgent first (overdue, due within 30 days, scheduled, completed), then the nearest deadline.
const SORTS = ['deadline', 'nextDue', 'contract', 'permitDate', 'validUntil'];
const DEFAULT_SORT = 'deadline';
const STATUS_FILTERS: { value: '' | DeadlineStatus; label: string }[] = [
  { value: '', label: 'すべて' },
  { value: 'OVERDUE', label: '期限超過' },
  { value: 'SOON', label: `${SOON_DAYS}日以内` }
];
const empty = (): Conditions => ({ contract: '', permit: '', product: '', model: '' });
const readConditions = (): Conditions => {
  const values = empty();
  for (const key of FIELDS) values[key] = queryText(route.query, key);
  return values;
};
const readBatch = () =>
  typeof route.query.batch === 'string' && /^[1-9][0-9]*$/.test(route.query.batch) ? route.query.batch : undefined;
const readStatus = (): '' | DeadlineStatus =>
  STATUS_FILTERS.some(f => f.value === route.query.status) ? (route.query.status as DeadlineStatus) : '';
const readSort = () => (SORTS.includes(queryText(route.query, 'sort')) ? queryText(route.query, 'sort') : DEFAULT_SORT);
const form = reactive(readConditions()),
  applied = reactive({ ...form });
const scopeBatch = ref(readBatch()),
  statusFilter = ref(readStatus()),
  rows = ref<any[]>([]),
  total = ref(0),
  page = ref(queryPage(route.query)),
  sortKey = ref(readSort()),
  sortOrder = ref<SortOrder>(queryOrder(route.query)),
  busy = ref(false);
const { mobile: searchMobile, open: searchOpen, toggle: toggleSearch, afterSearch } = useMobileSearchToggle();
const activeCount = computed(() => FIELDS.filter(key => applied[key].trim()).length);
const sortFilters = computed((): Record<string, string> =>
  sortKey.value === DEFAULT_SORT && sortOrder.value === 'asc' ? {} : { sort: sortKey.value, order: sortOrder.value }
);
const filters = computed(() => ({
  ...Object.fromEntries(FIELDS.map(key => [key, applied[key]])),
  ...sortFilters.value,
  status: statusFilter.value || undefined,
  batch: scopeBatch.value
}));
const { phone: listPhone, view: listView, setView } = useListView('monitor');
let seq = 0;
async function load() {
  const request = ++seq;
  busy.value = true;
  try {
    const d = await api<any>('/deadlines?' + query({ ...filters.value, page: page.value - 1 }));
    if (request === seq) {
      rows.value = d.rows;
      total.value = d.total;
    }
  } catch (e) {
    if (request === seq) {
      rows.value = [];
      total.value = 0;
      ElMessage.error(errorMessage(e));
    }
  } finally {
    if (request === seq) busy.value = false;
  }
}
function listQuery(): Record<string, string | undefined> {
  const q: Record<string, string | undefined> = {
    ...Object.fromEntries(FIELDS.map(key => [key, applied[key].trim() || undefined])),
    status: statusFilter.value || undefined,
    batch: scopeBatch.value
  };
  if (page.value > 1) q.page = String(page.value);
  return { ...q, ...sortFilters.value };
}
function writeUrl() {
  if (route.path !== LIST_PATH) return;
  const next = listQuery();
  if (!sameQuery(next, route.query)) void router.replace({ path: route.path, query: next });
}
function refresh() {
  writeUrl();
  void load();
}
function search() {
  Object.assign(applied, form);
  page.value = 1;
  refresh();
}
function clearScope() {
  scopeBatch.value = undefined;
  page.value = 1;
  refresh();
}
function clear() {
  Object.assign(form, empty());
  scopeBatch.value = undefined;
  search();
}
function changeStatus() {
  page.value = 1;
  refresh();
}
function onSortChange({ prop, order }: { prop: string; order: string | null }) {
  const next = order === 'ascending' ? 'asc' : order === 'descending' ? 'desc' : null;
  sortKey.value = next && SORTS.includes(prop) ? prop : DEFAULT_SORT;
  sortOrder.value = next || 'asc';
  page.value = 1;
  refresh();
}
// Back/forward and links adopt the URL; a bare /monitor (menu) keeps the shown list and restores its URL.
watch(
  () => route.fullPath,
  () => {
    if (route.path !== LIST_PATH) return;
    if (!Object.keys(route.query).length) {
      writeUrl();
      return;
    }
    if (sameQuery(listQuery(), route.query)) return;
    Object.assign(form, readConditions());
    Object.assign(applied, form);
    scopeBatch.value = readBatch();
    statusFilter.value = readStatus();
    page.value = queryPage(route.query);
    sortKey.value = readSort();
    sortOrder.value = queryOrder(route.query);
    void load();
  }
);
function annual(row: any, year: number) {
  const item = JSON.parse(row.years_json || '[]').find((entry: any) => entry.year === year);
  if (!item) return '—';
  return (
    [
      item.text,
      item.due && '期限：' + item.due,
      item.planned && '予定：' + item.planned,
      item.completed && '完了：' + item.completed,
      item.manualPlanned && '手動予定：' + item.manualPlanned,
      item.manualCompleted && '手動完了：' + item.manualCompleted,
      item.manualStatus && '手動状態：' + item.manualStatus
    ]
      .filter(Boolean)
      .join('\n') || '—'
  );
}
useCachedQuery(load);
</script>
<template>
  <DeletedRecordsLink scope="monitor" />
  <div v-if="scopeBatch" style="margin-bottom: 16px">
    <el-tag closable @close="clearScope">取込管理番号：{{ scopeBatch }}</el-tag>
  </div>
  <section class="panel monitor-search">
    <SearchCardHeading
      :mobile="searchMobile"
      :open="searchOpen"
      :active-count="activeCount"
      controls="monitor-search-body"
      @toggle="toggleSearch"
    />
    <div v-show="searchOpen" id="monitor-search-body" class="panel-body">
      <el-form
        label-position="top"
        @submit.prevent="
          search();
          afterSearch();
        "
        ><div class="search-layout">
          <div class="monitor-search-grid">
            <el-form-item label="契約番号" for="monitor-contract"
              ><el-input
                id="monitor-contract"
                v-model="form.contract"
                maxlength="200"
                placeholder="契約番号（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="輸出許可番号" for="monitor-permit"
              ><el-input
                id="monitor-permit"
                v-model="form.permit"
                maxlength="200"
                placeholder="輸出許可番号（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="商品名" for="monitor-product"
              ><el-input
                id="monitor-product"
                v-model="form.product"
                maxlength="200"
                placeholder="商品名（部分一致）"
                clearable
            /></el-form-item>
            <el-form-item label="型番" for="monitor-model"
              ><el-input
                id="monitor-model"
                v-model="form.model"
                maxlength="200"
                placeholder="型番（部分一致）"
                clearable
            /></el-form-item>
          </div>
          <div class="actions monitor-search-actions">
            <el-button native-type="button" @click="clear">クリア</el-button
            ><el-button type="primary" native-type="submit" :loading="busy">検索</el-button>
          </div>
        </div></el-form
      >
    </div>
  </section>
  <section class="panel">
    <header class="panel-heading monitor-result-heading">
      <span>検索結果（{{ total }} 件）</span>
      <el-radio-group
        v-model="statusFilter"
        size="small"
        class="deadline-filter"
        aria-label="記録上の期限で絞り込み"
        @change="changeStatus"
      >
        <el-radio-button v-for="f in STATUS_FILTERS" :key="f.value" :value="f.value">{{ f.label }}</el-radio-button>
      </el-radio-group>
    </header>
    <div class="panel-body">
      <p class="deadline-note">
        状態は、記録されている各年度の期限日と完了日だけをもとに表示しています。監視義務の判定ではありません。
      </p>
      <div v-if="listPhone" class="list-view-bar">
        <ListViewSwitch :model-value="listView" @update:model-value="setView" />
      </div>
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/deadlines"
        :filters="filters"
        :id="row => String(row.permit_id)"
        :fields="monitoringOutput"
        title="5年間監視データ"
        :loading="busy"
        v-slot="{ selection }"
        ><MonitorCards
          v-if="listView === 'card'"
          :rows="rows"
          :busy="busy"
          :selection="selection"
          @detail="row => router.push('/monitor/' + row.permit_id)"
        /><TableHorizontalScroll v-else class="business-table-wrap"
          ><el-table
            :ref="selection.setTable"
            @row-click="selection.onRowClick"
            :row-class-name="selection.rowClass"
            @select="selection.onSelect"
            @select-all="selection.onSelectAll"
            :data="rows"
            v-loading="busy"
            border
            stripe
            scrollbar-always-on
            :scrollbar-tabindex="0"
            row-key="permit_id"
            empty-text="該当するデータがありません"
            :default-sort="{ prop: sortKey, order: tableOrder(sortOrder) }"
            @sort-change="onSortChange"
          >
            <el-table-column type="selection" width="46" fixed="left" />
            <el-table-column label="状態" prop="deadline" sortable="custom" width="118"
              ><template #default="s"
                ><el-tag
                  v-if="s.row.deadline_status && s.row.deadline_status !== 'NONE'"
                  :type="deadlineTagTypes[s.row.deadline_status as DeadlineStatus]"
                  size="small"
                  effect="light"
                  >{{ deadlineLabel(s.row.deadline_status) }}</el-tag
                ><span v-else class="deadline-none">—</span></template
              ></el-table-column
            >
            <el-table-column label="次の期限" prop="nextDue" sortable="custom" min-width="176"
              ><template #default="s"
                ><template v-if="s.row.next_due_date"
                  ><div>{{ s.row.next_due_date }}（{{ s.row.next_due_year }}年目）</div>
                  <div class="deadline-days" :class="{ overdue: s.row.days_left < 0 }">
                    {{ daysText(s.row.days_left) }}
                  </div></template
                ><span v-else class="deadline-none">—</span></template
              ></el-table-column
            >
            <el-table-column label="契約番号" prop="contract" sortable="custom" min-width="140"
              ><template #default="s">{{ displayValue(s.row.contract_no) }}</template></el-table-column
            >
            <el-table-column label="輸出管理番号" min-width="160"
              ><template #default="s">{{ displayValue(s.row.export_no) }}</template></el-table-column
            >
            <el-table-column label="商品名" min-width="230" show-overflow-tooltip
              ><template #default="s">{{ displayValue(s.row.product_name) }}</template></el-table-column
            ><el-table-column label="型番" min-width="180"
              ><template #default="s">{{ displayValue(s.row.model_no) }}</template></el-table-column
            >
            <el-table-column label="メーカー" min-width="170"
              ><template #default="s">{{ displayValue(s.row.manufacturer) }}</template></el-table-column
            >
            <el-table-column label="輸出許可番号" min-width="180"
              ><template #default="s">{{ displayValue(s.row.export_permit_no) }}</template></el-table-column
            >
            <el-table-column label="許可日" prop="permitDate" sortable="custom" min-width="130"
              ><template #default="s">{{ displayValue(s.row.permit_date) }}</template></el-table-column
            >
            <el-table-column label="有効期限" prop="validUntil" sortable="custom" min-width="140"
              ><template #default="s">{{ displayValue(s.row.valid_until) }}</template></el-table-column
            >
            <el-table-column v-for="year in 5" :key="year" :label="year + '年目（原記録）'" min-width="220"
              ><template #default="s"
                ><div class="annual-source">{{ annual(s.row, year) }}</div></template
              ></el-table-column
            >
            <el-table-column
              v-for="column in [
                { key: 'person_in_charge', label: '担当者', width: 130 },
                { key: 'responsible_person', label: '責任者', width: 130 },
                { key: 'conditions_text', label: '条件内容', width: 300 }
              ]"
              :key="column.key"
              :label="column.label"
              :min-width="column.width"
              show-overflow-tooltip
              ><template #default="s">{{ displayValue(s.row[column.key]) }}</template></el-table-column
            >
            <el-table-column label="取込元" min-width="220"
              ><template #default="s"><SourceProvenance :record="s.row" /></template
            ></el-table-column>
            <el-table-column label="操作" width="90" fixed="right"
              ><template #default="s"
                ><el-button v-if="s.row.permit_id" size="small" @click="router.push('/monitor/' + s.row.permit_id)"
                  >詳細</el-button
                ></template
              ></el-table-column
            ></el-table
          ></TableHorizontalScroll
        > </SearchOutput
      ><el-pagination
        :pager-count="5"
        v-model:current-page="page"
        :page-size="20"
        :total="total"
        layout="total,prev,pager,next"
        @current-change="refresh"
        style="margin-top: 16px; justify-content: flex-end"
      />
    </div>
  </section>
</template>
<style scoped>
.annual-source {
  white-space: pre-wrap;
  line-height: 1.6;
}
.monitor-search > .panel-heading {
  padding: 14px 20px;
  font-size: var(--text-base);
}
.monitor-search > .panel-body {
  padding: 20px;
}
.monitor-search-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px 20px;
}
.monitor-search-grid .el-form-item {
  min-width: 0;
  margin: 0;
}
.monitor-search-grid :deep(.el-form-item__label) {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.5;
  height: auto;
  margin-bottom: 6px;
  padding: 0;
  color: var(--app-secondary);
}
.monitor-search-grid :deep(.el-input__wrapper) {
  border-radius: 8px;
  min-height: 40px;
  background: #fcfdff;
}
.monitor-search-grid :deep(.el-input__inner) {
  font-size: 0.875rem;
}
.monitor-search-actions {
  justify-content: flex-end;
  gap: 10px;
}
.monitor-search-actions .el-button {
  margin: 0;
  min-width: 80px;
  min-height: 38px;
  border-radius: 8px;
}
.search-layout {
  display: grid;
  gap: 18px;
}
.monitor-result-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
}
.deadline-note {
  margin: 0 0 12px;
  font-size: var(--text-xs);
  line-height: 1.7;
  color: var(--app-muted);
}
.deadline-days {
  font-size: var(--text-xs);
  color: var(--app-secondary);
}
.deadline-days.overdue {
  color: var(--el-color-danger);
  font-weight: 600;
}
.deadline-none {
  color: var(--app-muted);
}
@media (min-width: 1280px) {
  .search-layout {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 20px;
  }
  .search-layout .monitor-search-actions {
    min-height: 40px;
    align-items: center;
  }
}
@media (max-width: 1100px) {
  .monitor-search-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .monitor-search-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .monitor-search > .panel-body {
    padding: 14px;
  }
  .monitor-search > .panel-heading {
    padding: 10px 14px;
  }
  .search-layout {
    gap: 16px;
  }
}
</style>
