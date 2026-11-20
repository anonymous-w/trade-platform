<script setup lang="ts">
/** One list row on a phone: a selection checkbox (CSV / print) and a tappable body that opens the detail. */
defineProps<{ selected: boolean; label: string; disabled?: boolean }>();
const emit = defineEmits<{ toggle: []; open: [] }>();
function open(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('button,a,input,label,.el-checkbox')) return;
  if (window.getSelection()?.toString()) return;
  emit('open');
}
</script>
<template>
  <article class="record-card" :class="{ selected }" @click="open">
    <el-checkbox
      class="record-card-check"
      :model-value="selected"
      :disabled="disabled"
      :aria-label="label + 'を選択'"
      @change="emit('toggle')"
    />
    <div class="record-card-body">
      <div class="record-card-head"><slot name="head" /></div>
      <slot />
      <div class="record-card-foot">
        <span class="record-card-source"><slot name="foot" /></span>
        <el-button link type="primary" class="record-card-open" @click="emit('open')">詳細 ›</el-button>
      </div>
    </div>
  </article>
</template>
<style scoped>
.record-card {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 10px;
  margin-bottom: 10px;
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  cursor: pointer;
}
.record-card.selected {
  border-color: var(--el-color-primary-light-5);
  background: #f8fbff;
}
.record-card-check {
  height: 22px;
}
.record-card-body {
  min-width: 0;
}
.record-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.record-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--app-divider);
  font-size: var(--text-xs);
  color: var(--app-muted);
}
.record-card-source {
  min-width: 0;
  overflow-wrap: anywhere;
}
.record-card-open {
  flex-shrink: 0;
  font-size: var(--text-sm);
}
.record-card :deep(.card-contract) {
  font-weight: 700;
  font-size: var(--text-base);
  overflow-wrap: anywhere;
}
.record-card :deep(.card-aside) {
  flex-shrink: 0;
  font-size: var(--text-sm);
  color: var(--app-secondary);
  white-space: nowrap;
}
.record-card :deep(.card-title) {
  margin-top: 2px;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.record-card :deep(.card-meta) {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--app-secondary);
}
.record-card :deep(.card-meta b) {
  font-weight: 500;
  color: var(--app-text);
  overflow-wrap: anywhere;
}
</style>
