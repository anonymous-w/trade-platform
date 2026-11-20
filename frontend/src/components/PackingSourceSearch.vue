<script setup lang="ts">
import SearchOutput from './SearchOutput.vue';
import { sourceOutput } from '../searchOutputFields';
import { useCachedQuery } from '../composables/pageNavigation';
import { ref, reactive, computed } from 'vue';
import { ElMessage } from 'element-plus';
import { api, query, errorMessage } from '../api/http';
import PackingSourceTable from './PackingSourceTable.vue';
import SearchPanel from './SearchPanel.vue';
defineProps<{ containerMode?: boolean }>();
const form = reactive({
  keyword: '',
  model: '',
  container: '',
  departurePort: '',
  destinationPort: '',
  reviewOnly: false
});
const rows = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  loading = ref(false);
const advancedCount = computed(
  () => [form.departurePort, form.destinationPort].filter(value => value.trim()).length + Number(form.reviewOnly)
);
let sequence = 0,
  applied = { ...form };
async function load() {
  const request = ++sequence;
  loading.value = true;
  try {
    const data = await api<any>('/packing-sources?' + query({ ...applied, page: page.value - 1, size: 20 }));
    if (request === sequence) {
      rows.value = data.rows;
      total.value = data.total;
    }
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
function search() {
  applied = { ...form };
  page.value = 1;
  void load();
}
function reset() {
  Object.assign(form, {
    keyword: '',
    model: '',
    container: '',
    departurePort: '',
    destinationPort: '',
    reviewOnly: false
  });
  search();
}
useCachedQuery(load);
</script>
<template>
  <SearchPanel
    title="Excel取込資料の検索"
    layout="keyword"
    :busy="loading"
    :advanced-count="advancedCount"
    @search="search"
    @reset="reset"
  >
    <el-form-item label="キーワード"
      ><el-input
        v-model="form.keyword"
        clearable
        maxlength="200"
        placeholder="契約番号・設備・型番・分解部名称・コンテナ・港"
    /></el-form-item>
    <el-form-item label="型番"><el-input v-model="form.model" clearable maxlength="200" /></el-form-item>
    <el-form-item label="コンテナ"
      ><el-input v-model="form.container" clearable maxlength="200" placeholder="40HQ / 20FR"
    /></el-form-item>
    <template #advanced>
      <el-form-item label="出発港"><el-input v-model="form.departurePort" clearable maxlength="200" /></el-form-item>
      <el-form-item label="目的港"><el-input v-model="form.destinationPort" clearable maxlength="200" /></el-form-item>
      <el-form-item label="確認事項"><el-checkbox v-model="form.reviewOnly">要確認のみ</el-checkbox></el-form-item>
    </template>
  </SearchPanel>
  <section class="panel">
    <header class="panel-heading">検索結果（包装明細 {{ total }} 行） · Excel原資料／未確認</header>
    <div class="panel-body">
      <p v-if="containerMode" class="source-business-note">
        コンテナは契約単位の記載です。包装行の重複を箱数として合算しないでください。
      </p>
      <SearchOutput
        :rows="rows"
        :total="total"
        endpoint="/packing-sources"
        :filters="applied"
        :id="row => String(row.sourceId)"
        :fields="sourceOutput"
        title="包装資料"
        :loading="loading"
        ><PackingSourceTable :rows="rows" :loading="loading" :container-first="containerMode" show-source
      /></SearchOutput>
      <el-pagination
        :pager-count="5"
        v-model:current-page="page"
        :page-size="20"
        :total="total"
        layout="prev,pager,next,total"
        class="source-pagination"
        @current-change="load"
      />
    </div>
  </section>
</template>
<style scoped>
.source-pagination {
  margin-top: 16px;
  max-width: 100%;
  overflow: auto;
}
</style>
