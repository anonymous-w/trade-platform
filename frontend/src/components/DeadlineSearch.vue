<script setup lang="ts">
import TableHorizontalScroll from './TableHorizontalScroll.vue';
import SearchOutput from './SearchOutput.vue';
import { monitoringOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import DeletedRecordsLink from './DeletedRecordsLink.vue';
import { displayValue } from '../api/display';
import SearchPanel from './SearchPanel.vue';
import SearchDateRange from './SearchDateRange.vue';
import SourceProvenance from './SourceProvenance.vue';
import SearchCardHeading from './SearchCardHeading.vue';
import { useMobileSearchToggle } from '../composables/mobileSearchToggle';
const props = defineProps<{ mode: 'sales' | 'monitor' }>(),
  router = useRouter(),
  route = useRoute();
const scopeBatch = ref(
  typeof route.query.batch === 'string' && /^[1-9][0-9]*$/.test(route.query.batch) ? route.query.batch : undefined
);
const empty = () => ({
  contract: '',
  product: '',
  model: '',
  permit: '',
  person: '',
  dateType: props.mode === 'monitor' ? 'validUntil' : 'permitDate',
  dateFrom: '',
  dateTo: ''
});
const form = ref(empty()),
  rows = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false);
const dateLabels: Record<string, string> = {
  permitDate: '経済産業省輸出許可日',
  validUntil: '有効期限',
  blDate: '貨物B/L日付'
};
const advancedCount = computed(() => {
  const values =
    props.mode === 'monitor'
      ? [form.value.product, form.value.model, form.value.permit]
      : [form.value.permit, form.value.person];
  return (
    values.filter(value => value.trim()).length +
    (props.mode === 'sales' && form.value.dateType !== 'permitDate' && !!(form.value.dateFrom || form.value.dateTo)
      ? 1
      : 0)
  );
});
const applied = ref({ ...form.value });
const { mobile: searchMobile, open: searchOpen, toggle: toggleSearch, afterSearch } = useMobileSearchToggle();
const monitorActiveCount = computed(
  () =>
    [applied.value.contract, applied.value.permit, applied.value.product, applied.value.model].filter(value =>
      value.trim()
    ).length
);
let seq = 0;
function queryFilters() {
  const { contract, permit, product, model } = applied.value;
  return props.mode === 'monitor' ? { contract, permit, product, model } : applied.value;
}
async function load() {
  const request = ++seq;
  busy.value = true;
  try {
    const d = await api<any>(
      '/deadlines?' + query({ ...queryFilters(), page: page.value - 1, batch: scopeBatch.value })
    );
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
function search() {
  if (props.mode === 'sales' && form.value.dateFrom && form.value.dateTo && form.value.dateFrom > form.value.dateTo)
    return ElMessage.warning('開始日は終了日以前を指定してください');
  applied.value = { ...form.value };
  page.value = 1;
  void load();
}
function clearScope() {
  scopeBatch.value = undefined;
  const q = { ...route.query };
  delete q.batch;
  void router.replace({ path: route.path, query: q });
  page.value = 1;
  void load();
}
function clear() {
  form.value = empty();
  const had = !!scopeBatch.value;
  scopeBatch.value = undefined;
  if (had) {
    const q = { ...route.query };
    delete q.batch;
    void router.replace({ path: route.path, query: q });
  }
  search();
}
watch(
  () => [route.path, route.query.batch],
  () => {
    if (route.path !== '/' + props.mode && !(props.mode === 'sales' && route.path === '/sales')) return;
    const next =
      typeof route.query.batch === 'string' && /^[1-9][0-9]*$/.test(route.query.batch) ? route.query.batch : undefined;
    if (next !== scopeBatch.value) {
      scopeBatch.value = next;
      page.value = 1;
      void load();
    }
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
  <section v-if="mode === 'monitor'" class="panel monitor-search">
    <SearchCardHeading
      :mobile="searchMobile"
      :open="searchOpen"
      :active-count="monitorActiveCount"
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
  <SearchPanel v-else :busy="busy" :advanced-count="advancedCount" @search="search" @reset="clear">
    <el-form-item label="契約番号"><el-input v-model="form.contract" clearable maxlength="200" /></el-form-item>
    <el-form-item label="商品名 / 型番"
      ><div class="paired-inputs">
        <el-input v-model="form.product" aria-label="商品名" placeholder="商品名" clearable maxlength="200" /><el-input
          v-model="form.model"
          aria-label="型番"
          placeholder="型番"
          clearable
          maxlength="200"
        /></div
    ></el-form-item>
    <el-form-item :label="dateLabels[form.dateType]"
      ><SearchDateRange v-model:from="form.dateFrom" v-model:to="form.dateTo"
    /></el-form-item>
    <template #advanced>
      <el-form-item label="輸出許可番号"><el-input v-model="form.permit" clearable maxlength="200" /></el-form-item>
      <el-form-item label="担当者"><el-input v-model="form.person" clearable maxlength="200" /></el-form-item>
      <el-form-item label="日付種類"
        ><el-select v-model="form.dateType"
          ><el-option v-for="(label, value) in dateLabels" :key="value" :label="label" :value="value" /></el-select
      ></el-form-item>
    </template>
  </SearchPanel>
  <section class="panel">
    <header class="panel-heading">検索結果（{{ total }} 件）</header>
    <div class="panel-body">
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/deadlines"
        :filters="{ ...queryFilters(), batch: scopeBatch }"
        :id="row => String(row.permit_id)"
        :fields="monitoringOutput"
        title="5年間監視データ"
        :loading="busy"
        v-slot="{ selection }"
        ><TableHorizontalScroll class="business-table-wrap"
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
          >
            <el-table-column type="selection" width="46" fixed="left" />
            <el-table-column label="契約番号" min-width="140"
              ><template #default="s">{{ displayValue(s.row.contract_no) }}</template></el-table-column
            >
            <el-table-column v-if="mode === 'monitor'" label="輸出管理番号" min-width="160"
              ><template #default="s">{{ displayValue(s.row.export_no) }}</template></el-table-column
            >
            <el-table-column label="商品名" min-width="230" show-overflow-tooltip
              ><template #default="s">{{ displayValue(s.row.product_name) }}</template></el-table-column
            ><el-table-column label="型番" min-width="180"
              ><template #default="s">{{ displayValue(s.row.model_no) }}</template></el-table-column
            >
            <template v-if="mode === 'monitor'">
              <el-table-column
                v-for="column in [
                  { key: 'manufacturer', label: 'メーカー', width: 170 },
                  { key: 'export_permit_no', label: '輸出許可番号', width: 180 },
                  { key: 'permit_date', label: '許可日', width: 125 },
                  { key: 'valid_until', label: '有効期限', width: 125 }
                ]"
                :key="column.key"
                :label="column.label"
                :min-width="column.width"
                ><template #default="s">{{ displayValue(s.row[column.key]) }}</template></el-table-column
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
            </template>
            <el-table-column label="取込元" min-width="220"
              ><template #default="s"><SourceProvenance :record="s.row" /></template
            ></el-table-column>
            <el-table-column label="操作" width="90" fixed="right"
              ><template #default="s"
                ><el-button
                  v-if="s.row.permit_id"
                  size="small"
                  @click="
                    router.push(
                      mode === 'sales' ? '/sales/contracts/' + s.row.permit_id : '/monitor/' + s.row.permit_id
                    )
                  "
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
        @current-change="load"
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
</style>

<style scoped>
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
.monitor-search-actions {
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
.monitor-search-actions .el-button {
  margin: 0;
  min-width: 80px;
  min-height: 38px;
  border-radius: 8px;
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
    padding: 12px 14px;
  }
  .monitor-search-actions {
    margin-top: 16px;
  }
}
</style>

<style scoped>
/* Wide screens: conditions and buttons share one row; narrower screens keep the buttons below. */
.search-layout {
  display: grid;
  gap: 18px;
}
.search-layout .monitor-search-actions {
  margin-top: 0;
}
.monitor-search-grid :deep(.el-input__inner) {
  font-size: 0.875rem;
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
@media (max-width: 640px) {
  .search-layout {
    gap: 16px;
  }
  .monitor-search .search-card-heading {
    padding: 10px 14px;
  }
}
</style>
