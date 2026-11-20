<script setup lang="ts">
import SearchOutput from './SearchOutput.vue';
import { salesOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import SearchPanel from './SearchPanel.vue';
const router = useRouter(),
  search = ref(''),
  page = ref(1),
  rows = ref<any[]>([]),
  total = ref(0),
  busy = ref(false);
let sequence = 0;
let applied = search.value;
function applySearch() {
  applied = search.value;
  page.value = 1;
  void load();
}
async function load() {
  const request = ++sequence;
  busy.value = true;
  try {
    const data = await api<any>('/sales?' + query({ q: applied, page: page.value - 1 }));
    if (request !== sequence) return;
    rows.value = data.rows;
    total.value = data.total;
  } catch (e) {
    if (request === sequence) {
      rows.value = [];
      total.value = 0;
      ElMessage.error(errorMessage(e));
    }
  } finally {
    if (request === sequence) busy.value = false;
  }
}
useCachedQuery(load);
</script>
<template>
  <div class="banner">販売データの入力・承認ルールは未確定のため、初版は検索と閲覧のみ対応します。</div>
  <SearchPanel
    :busy="busy"
    @search="applySearch"
    @reset="
      search = '';
      applySearch();
    "
  >
    <el-form-item label="受注No. / 取引先"><el-input v-model="search" clearable /></el-form-item>
  </SearchPanel>
  <section class="panel">
    <header class="panel-heading toolbar" style="margin: 0">
      <span>検索結果一覧（{{ total }} 件）</span>
    </header>
    <div class="panel-body">
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/sales"
        :filters="{ q: applied }"
        :id="row => String(row.order_id)"
        :fields="salesOutput"
        title="販売データ"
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
          :data="rows"
          border
          stripe
          ><el-table-column type="selection" width="46" fixed="left" /><el-table-column
            prop="order_no"
            label="受注No."
          /><el-table-column prop="order_date" label="受注日" /><el-table-column
            prop="customer_name"
            label="取引先"
          /><el-table-column prop="total_amount" label="金額" /><el-table-column
            prop="currency_code"
            label="通貨"
            width="90"
          /><el-table-column prop="order_status" label="受注状態" /><el-table-column label="操作" width="100"
            ><template #default="s"
              ><el-button type="primary" plain size="small" @click="router.push('/sales/' + s.row.order_id)"
                >詳細</el-button
              ></template
            ></el-table-column
          ></el-table
        ></SearchOutput
      ><el-pagination
        :pager-count="5"
        v-model:current-page="page"
        :page-size="20"
        :total="total"
        layout="prev,pager,next"
        style="justify-content: flex-end; margin-top: 16px"
        @current-change="load"
      />
    </div>
  </section>
</template>
