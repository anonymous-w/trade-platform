<script setup lang="ts">
defineProps<{ label: string; accept: string; fileName?: string; disabled?: boolean }>();
defineEmits<{ change: [event: Event] }>();
</script>
<template>
  <label class="import-file-picker" :class="{ 'is-disabled': disabled }">
    <span class="file-choose">ファイルを選択</span>
    <span class="file-name" :title="fileName">{{ fileName || '未選択' }}</span>
    <input type="file" :aria-label="label" :accept="accept" :disabled="disabled" @change="$emit('change', $event)" />
  </label>
</template>
<style scoped>
.import-file-picker {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1 1 18rem;
  min-width: 0;
  max-width: 46rem;
  padding: 5px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-surface);
  cursor: pointer;
}
.file-choose {
  flex-shrink: 0;
  padding: 8px 12px;
  border-radius: 5px;
  background: var(--app-tint);
  color: var(--app-brand);
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.5;
}
.file-name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.875rem;
  color: var(--app-text);
  padding-right: 10px;
}
.import-file-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.import-file-picker:hover {
  border-color: #9cb5c8;
}
.import-file-picker:focus-within {
  outline: 2px solid var(--app-focus);
  outline-offset: 2px;
}
.is-disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.is-disabled input {
  cursor: not-allowed;
}
@media (max-width: 640px) {
  .import-file-picker {
    flex-basis: 100%;
    gap: 8px;
  }
  .file-choose,
  .file-name {
    font-size: 0.8125rem;
  }
  .file-choose {
    padding: 8px 10px;
  }
}
</style>
