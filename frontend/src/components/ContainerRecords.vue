<script setup lang="ts">
import SearchOutput from './SearchOutput.vue';
import { containerOutput } from '../searchOutputFields';
import SearchPanel from './SearchPanel.vue';
import { useCachedQuery } from '../composables/pageNavigation';
import { ref, reactive } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
const router = useRouter(),
  form = reactive({ model: '', type: '', basis: '' }),
  rows = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  loading = ref(false);
let sequence = 0;
let applied = { ...form };
function applySearch() {
  applied = { ...form };
  page.value = 1;
  void load();
}
async function load() {
  const request = ++sequence;
  loading.value = true;
  try {
    const data = await api<any>('/containers?' + query({ ...applied, page: page.value - 1 }));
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
    if (request === sequence) loading.value = false;
  }
}
useCachedQuery(load);
</script>
<template>
  <div class="banner">数量は出典区分を確認してください。DOCUMENTED は書類記載値、ACTUAL は実績確認済みです。</div>
  <SearchPanel :busy="loading" :show-reset="false" @search="applySearch">
    <el-form-item label="型番"><el-input v-model="form.model" placeholder="SPG-X" /></el-form-item>
    <el-form-item label="箱種"><el-input v-model="form.type" placeholder="20DRY" /></el-form-item>
    <el-form-item label="記録根拠"
      ><el-select v-model="form.basis"
        ><el-option label="すべて" value="" /><el-option label="PLANNED" value="PLANNED" /><el-option
          label="DOCUMENTED"
          value="DOCUMENTED" /><el-option label="ACTUAL" value="ACTUAL" /></el-select
    ></el-form-item>
  </SearchPanel>
  <section class="panel">
    <header class="panel-heading">履歴一覧（{{ total }} 件）</header>
    <div class="panel-body">
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/containers"
        :filters="applied"
        :id="row => String(row.export_container_id)"
        :fields="containerOutput"
        title="コンテナ実績"
        :loading="loading"
        v-slot="{ selection }"
        ><el-table
          :ref="selection.setTable"
          :row-key="selection.rowKey"
          @row-click="selection.onRowClick"
          :row-class-name="selection.rowClass"
          @select="selection.onSelect"
          @select-all="selection.onSelectAll"
          v-loading="loading"
          :data="rows"
          border
          stripe
          ><el-table-column type="selection" width="46" fixed="left" /><el-table-column
            prop="export_no"
            label="輸出No."
          /><el-table-column prop="models" label="型番" /><el-table-column
            prop="customer_name"
            label="取引先"
          /><el-table-column prop="container_type" label="箱種" /><el-table-column
            prop="container_qty"
            label="数量"
            width="70"
          /><el-table-column prop="record_basis" label="根拠" /><el-table-column label="操作" width="90"
            ><template #default="s"
              ><el-button size="small" @click="router.push('/exports/' + s.row.export_id)">詳細</el-button></template
            ></el-table-column
          ></el-table
        ></SearchOutput
      ><el-pagination
        :pager-count="5"
        v-model:current-page="page"
        style="margin-top: 16px; justify-content: end"
        layout="prev,pager,next"
        :total="total"
        :page-size="20"
        @current-change="load"
      />
    </div>
  </section>
</template>
