<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import RegistrationForm from './RegistrationForm.vue';
import ManualRegistrationForm from './ManualRegistrationForm.vue';
const route = useRoute(),
  router = useRouter(),
  type = computed(() =>
    route.query.type === 'packing' ? 'packing' : route.query.type === 'monitor' ? 'monitor' : 'invoice'
  );
function select(value: unknown) {
  if (['packing', 'invoice', 'monitor'].includes(String(value)) && value !== type.value)
    void router.push({ path: '/registration', query: { type: String(value) } });
}
</script>
<template>
  <div class="registration-type-switch">
    <el-radio-group :model-value="type" aria-label="登録データの種類" @update:model-value="select"
      ><el-radio-button value="invoice">インボイス</el-radio-button
      ><el-radio-button value="packing">パッキングリスト</el-radio-button
      ><el-radio-button value="monitor">5年間監視</el-radio-button></el-radio-group
    >
  </div>
  <RegistrationForm v-if="type === 'packing'" key="packing" />
  <ManualRegistrationForm v-else :key="type" :kind="type" />
</template>
<style scoped>
.registration-type-switch {
  display: flex;
  margin-bottom: 24px;
  max-width: 100%;
}
.registration-type-switch :deep(.el-radio-group) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
  width: min(100%, 48rem);
}
.registration-type-switch :deep(.el-radio-button) {
  min-width: 0;
}
.registration-type-switch :deep(.el-radio-button__inner) {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0 !important;
  border-radius: 7px !important;
  box-shadow: none !important;
  min-height: 42px;
  padding: 10px 12px;
  background: transparent;
  font-size: var(--text-sm);
  line-height: 1.5;
  white-space: nowrap;
}
.registration-type-switch :deep(.is-active .el-radio-button__inner) {
  background: var(--app-primary);
  color: #fff;
}
@media (max-width: 480px) {
  .registration-type-switch :deep(.el-radio-group) {
    grid-template-columns: 1fr;
  }
  .registration-type-switch {
    margin-bottom: 16px;
  }
}
</style>
