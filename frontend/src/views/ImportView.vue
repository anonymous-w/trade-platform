<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DeadlineImportPanel from '../components/DeadlineImportPanel.vue';
import PackingImportPanel from '../components/PackingImportPanel.vue';
import WorkbookSourceImportPanel from '../components/WorkbookSourceImportPanel.vue';
import PageBottomBar from '../components/PageBottomBar.vue';
import BackButton from '../components/BackButton.vue';
type ImportType = 'packing' | 'invoice' | 'monitor';
const route = useRoute(),
  router = useRouter(),
  selectedType = (): ImportType =>
    route.query.type === 'monitor' ? 'monitor' : route.query.type === 'packing' ? 'packing' : 'invoice';
const type = ref<ImportType>(selectedType());
const visited = reactive({
  packing: type.value === 'packing',
  invoice: type.value === 'invoice',
  monitor: type.value === 'monitor'
});
watch(
  () => [route.path, route.query.type],
  () => {
    if (route.path === '/import') type.value = selectedType();
  }
);
watch(type, value => {
  visited[value] = true;
  if (route.path === '/import') void router.replace({ path: route.path, query: { ...route.query, type: value } });
});
</script>
<template>
  <div class="import-type-switch">
    <el-radio-group v-model="type" aria-label="取込みデータの種類"
      ><el-radio-button value="invoice">インボイス集計</el-radio-button
      ><el-radio-button value="packing">パッキングリスト集計</el-radio-button
      ><el-radio-button value="monitor">5年間監視データ</el-radio-button></el-radio-group
    >
  </div>
  <div v-if="visited.packing" v-show="type === 'packing'"><PackingImportPanel /></div>
  <div v-if="visited.invoice" v-show="type === 'invoice'"><WorkbookSourceImportPanel kind="invoice" /></div>
  <div v-if="visited.monitor" v-show="type === 'monitor'"><DeadlineImportPanel /></div>
  <PageBottomBar
    ><template #back><BackButton @click="router.push('/home')" /></template
  ></PageBottomBar>
</template>
<style scoped>
.import-type-switch {
  display: flex;
  margin-bottom: 1.5rem;
  max-width: 100%;
}
.import-type-switch :deep(.el-radio-group) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
  max-width: 100%;
  width: min(100%, 48rem);
}
.import-type-switch :deep(.el-radio-button) {
  min-width: 0;
}
.import-type-switch :deep(.el-radio-button__inner) {
  border: 0 !important;
  border-radius: 7px !important;
  box-shadow: none !important;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 9px 12px;
  background: transparent;
  font-size: var(--text-sm);
  line-height: 1.5;
  white-space: nowrap;
}
.import-type-switch :deep(.is-active .el-radio-button__inner) {
  background: var(--app-primary);
  color: #fff;
}
@media (max-width: 760px) {
  .import-type-switch {
    margin-bottom: 1rem;
  }
  .import-type-switch :deep(.el-radio-group) {
    grid-template-columns: 1fr;
    width: 100%;
  }
}
</style>
