<script setup lang="ts">
withDefaults(defineProps<{ open: boolean; title: string; returnLabel?: string }>(), {
  returnLabel: 'プレビューに戻る'
});
const emit = defineEmits<{ close: [] }>();
</script>
<template>
  <el-dialog
    :model-value="open"
    :title="title"
    class="import-review-dialog"
    width="min(1040px,94vw)"
    top="4vh"
    append-to-body
    destroy-on-close
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <slot />
    <template #footer
      ><el-button type="primary" @click="emit('close')">{{ returnLabel }}</el-button></template
    >
  </el-dialog>
</template>
<style>
.import-review-dialog.el-dialog {
  display: flex;
  flex-direction: column;
  max-height: 92vh;
  max-height: 92dvh;
  margin-bottom: 0;
}
.import-review-dialog > .el-dialog__header,
.import-review-dialog > .el-dialog__footer {
  flex-shrink: 0;
}
.import-review-dialog > .el-dialog__body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 4px;
}
.import-review-dialog > .el-dialog__footer {
  padding-top: 16px;
  margin-top: 16px;
  border-top: 1px solid var(--app-border);
}
.import-review-dialog > .el-dialog__footer .el-button {
  min-width: 148px;
  min-height: 40px;
}
</style>
