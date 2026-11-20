<script setup lang="ts">
defineProps<{ mobile: boolean; open: boolean; activeCount: number; controls: string }>();
defineEmits<{ toggle: [] }>();
</script>
<template>
  <header class="panel-heading search-card-heading">
    <h2>
      <button
        v-if="mobile"
        type="button"
        class="search-card-toggle"
        :aria-expanded="open"
        :aria-controls="controls"
        @click="$emit('toggle')"
      >
        <span>検索条件</span>
        <span v-if="activeCount" class="search-card-count">{{ activeCount }}件指定中</span>
        <svg class="search-card-chevron" :class="{ open }" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="m6 8 4 4 4-4"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <template v-else>検索条件</template>
    </h2>
  </header>
</template>
<style scoped>
.search-card-heading h2 {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.5;
  color: var(--app-brand);
}
.search-card-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.search-card-count {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--el-color-primary-light-9);
  color: var(--app-primary);
  font-size: var(--text-xs);
  font-weight: 500;
  white-space: nowrap;
}
.search-card-chevron {
  width: 18px;
  height: 18px;
  margin-left: auto;
  flex-shrink: 0;
  color: var(--app-secondary);
  transition: transform 0.16s ease;
}
.search-card-chevron.open {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: reduce) {
  .search-card-chevron {
    transition: none;
  }
}
</style>
