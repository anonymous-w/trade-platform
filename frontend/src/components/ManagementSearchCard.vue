<script setup lang="ts">
defineProps<{ layout: 'users' | 'deleted' }>();
</script>
<template>
  <section class="panel management-search" :class="'management-search--' + layout">
    <header class="panel-heading">検索条件</header>
    <div class="panel-body"><slot /></div>
  </section>
</template>
<style scoped>
.management-search > .panel-heading {
  padding: 14px 20px;
  font-size: var(--text-base);
}
.management-search > .panel-body {
  padding: 20px;
}
.management-search :deep(.management-search-fields) {
  display: grid;
  gap: 16px 20px;
  margin: 0;
  align-items: end;
}
.management-search--users :deep(.management-search-fields) {
  grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr)) auto;
}
.management-search--deleted :deep(.management-search-fields) {
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
}
.management-search :deep(.el-form-item) {
  min-width: 0;
  margin: 0;
}
.management-search :deep(.el-form-item__label) {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.5;
  height: auto;
  margin-bottom: 6px;
  padding: 0;
  color: var(--app-secondary);
}
.management-search :deep(.el-select) {
  width: 100%;
}
.management-search :deep(.el-input__wrapper),
.management-search :deep(.el-select__wrapper) {
  border-radius: 8px;
  min-height: 40px;
  background: #fcfdff;
}
.management-search :deep(.management-search-actions) {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin: 0;
  align-items: center;
  min-height: 40px;
  flex-wrap: wrap;
}
.management-search :deep(.management-search-actions .el-button) {
  margin: 0;
  min-width: 80px;
  min-height: 38px;
  border-radius: 8px;
}
@media (max-width: 1100px) {
  .management-search :deep(.management-search-actions) {
    grid-column: 1/-1;
  }
  .management-search--deleted :deep(.management-search-fields) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  }
}
@media (max-width: 1100px) and (min-width: 641px) {
  .management-search--users :deep(.management-search-fields) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .management-search--users :deep(.el-form-item:first-child) {
    grid-column: 1/-1;
  }
}
@media (max-width: 640px) {
  .management-search :deep(.management-search-fields) {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .management-search > .panel-body {
    padding: 14px;
  }
  .management-search > .panel-heading {
    padding: 12px 14px;
  }
  .management-search :deep(.management-search-actions) {
    margin-top: 4px;
  }
}
</style>
