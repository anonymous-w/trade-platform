<script setup lang="ts">
import SearchOutput from './SearchOutput.vue';
import { exportOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { ref, reactive, computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import SearchPanel from './SearchPanel.vue';
import SearchDateRange from './SearchDateRange.vue';
const router = useRouter();
const form = reactive({ keyword: '', invoiceNo: '', model: '', equipment: '', customer: '', dateFrom: '', dateTo: '' });
const records = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false);
const advancedCount = computed(() => [form.keyword, form.customer].filter(value => value.trim()).length);
let sequence = 0;
let applied = { ...form };
async function load() {
  const request = ++sequence;
  busy.value = true;
  try {
    const data = await api<any>('/exports?' + query({ ...applied, page: page.value - 1, size: 20 }));
    if (request !== sequence) return;
    records.value = data.rows;
    total.value = data.total;
  } catch (e) {
    if (request === sequence) {
      records.value = [];
      total.value = 0;
      ElMessage.error(errorMessage(e));
    }
  } finally {
    if (request === sequence) busy.value = false;
  }
}
function search() {
  if (form.dateFrom && form.dateTo && form.dateFrom > form.dateTo)
    return ElMessage.warning('開始日は終了日以前を指定してください');
  applied = { ...form };
  page.value = 1;
  void load();
}
function reset() {
  Object.assign(form, { keyword: '', invoiceNo: '', model: '', equipment: '', customer: '', dateFrom: '', dateTo: '' });
  search();
}
useCachedQuery(load);
</script>
<template>
  <SearchPanel :busy="busy" :advanced-count="advancedCount" @search="search" @reset="reset">
    <el-form-item label="Invoice No."><el-input v-model="form.invoiceNo" clearable /></el-form-item>
    <el-form-item label="機種名 / 型番"
      ><div class="paired-inputs">
        <el-input v-model="form.equipment" aria-label="機種名" placeholder="機種名" clearable /><el-input
          v-model="form.model"
          aria-label="型番"
          placeholder="型番"
          clearable
        /></div
    ></el-form-item>
    <el-form-item label="出荷日"
      ><SearchDateRange v-model:from="form.dateFrom" v-model:to="form.dateTo"
    /></el-form-item>
    <template #advanced>
      <el-form-item label="キーワード（輸出No.・Invoice・設備・型番・取引先）"
        ><el-input v-model="form.keyword" clearable placeholder="SYN26 / SPG-X など"
      /></el-form-item>
      <el-form-item label="取引先"><el-input v-model="form.customer" clearable /></el-form-item>
    </template>
  </SearchPanel>
  <section class="panel">
    <header class="panel-heading toolbar" style="margin: 0">
      <span>検索結果一覧（{{ total }} 件）</span>
    </header>
    <div class="panel-body">
      <div class="scrollable-table">
        <SearchOutput
          :rows="records"
          :total="total"
          endpoint="/exports"
          :filters="applied"
          :id="row => String(row.export_id)"
          :fields="exportOutput"
          title="登録済み輸出"
          :loading="busy"
          v-slot="{ selection }"
          ><el-table
            :ref="selection.setTable"
            :row-key="selection.rowKey"
            @row-click="selection.onRowClick"
            :row-class-name="selection.rowClass"
            @select="selection.onSelect"
            @select-all="selection.onSelectAll"
            v-loading="busy"
            :data="records"
            stripe
            border
            ><el-table-column type="selection" width="46" fixed="left" /><el-table-column
              prop="export_no"
              label="輸出No."
              min-width="130"
            /><el-table-column prop="invoice_no" label="Invoice No." min-width="140" /><el-table-column
              prop="export_date"
              label="出荷日"
              width="118"
            /><el-table-column prop="equipment" label="設備名" min-width="175" show-overflow-tooltip /><el-table-column
              prop="models"
              label="型番"
              min-width="105"
            /><el-table-column
              prop="customer_name"
              label="取引先"
              min-width="155"
              show-overflow-tooltip
            /><el-table-column prop="containers" label="Container" min-width="185" /><el-table-column
              label="操作"
              width="94"
              fixed="right"
              ><template #default="scope"
                ><el-button size="small" type="primary" plain @click="router.push('/exports/' + scope.row.export_id)"
                  >詳細</el-button
                ></template
              ></el-table-column
            ></el-table
          ></SearchOutput
        >
      </div>
      <div style="margin-top: 15px; display: flex; justify-content: flex-end">
        <el-pagination
          :pager-count="5"
          v-model:current-page="page"
          :page-size="20"
          layout="prev,pager,next"
          :total="total"
          @current-change="load"
        />
      </div>
    </div>
  </section>
</template>
