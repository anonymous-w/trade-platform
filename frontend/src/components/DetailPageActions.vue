<script setup lang="ts">
import { onMounted, ref } from 'vue';
const ready = ref(false);
onMounted(() => {
  ready.value = true;
});
</script>
<template>
  <Teleport v-if="ready" to="#page-header-actions"
    ><div class="detail-page-actions"><slot /></div
  ></Teleport>
</template>
<style scoped>
.detail-page-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
}
.detail-page-actions :deep(.el-button) {
  margin: 0;
  min-height: 38px;
}
@media print {
  .detail-page-actions {
    display: none;
  }
}
</style>
