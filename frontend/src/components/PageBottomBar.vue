<script setup lang="ts">
/** Bottom action bar shared by all pages: back button at the bottom left, page actions on the right. */
</script>
<template>
  <div class="page-bottom-bar" role="group" aria-label="ページ操作">
    <div class="page-bottom-start"><slot name="back" /></div>
    <div class="page-bottom-end"><slot /></div>
  </div>
</template>
<style scoped>
/* Same look as the data registration action bar. */
.page-bottom-bar {
  position: sticky;
  bottom: 12px;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 16px;
  margin-bottom: 8px;
  padding: 14px 18px;
  border: 1px solid #dce5ed;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 8px 32px #20384e12;
}
.page-bottom-start,
.page-bottom-end {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
}
.page-bottom-end {
  margin-left: auto;
}
.page-bottom-end:empty {
  display: none;
}
.page-bottom-bar :deep(.el-button) {
  min-height: 42px;
  height: auto;
  min-width: 96px;
  margin-left: 0;
  padding: 10px 20px;
  border-radius: 7px;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.5;
}
@media (max-width: 640px) {
  .page-bottom-bar {
    bottom: 0;
    padding: 10px;
    gap: 8px;
    border-radius: 8px;
  }
  .page-bottom-start,
  .page-bottom-end {
    gap: 8px;
  }
  .page-bottom-bar :deep(.el-button) {
    min-height: 44px;
    min-width: 64px;
    padding: 10px 12px;
    font-size: 0.8125rem;
  }
}
@media print {
  .page-bottom-bar {
    display: none;
  }
}
</style>
