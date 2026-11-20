<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId } from 'vue';
withDefaults(
  defineProps<{
    busy?: boolean;
    advancedCount?: number;
    title?: string;
    layout?: 'equal' | 'keyword';
    showReset?: boolean;
  }>(),
  {
    busy: false,
    advancedCount: 0,
    title: '検索条件',
    layout: 'equal',
    showReset: true
  }
);
defineEmits<{ search: []; reset: [] }>();
const expanded = ref(false);
const advancedId = useId();
const body = ref<HTMLElement | null>(null);
const actions = ref<HTMLElement | null>(null);
let animations: Animation[] = [];
let change = 0;

async function toggleAdvanced() {
  const request = ++change;
  const before = body.value?.getBoundingClientRect();
  const previousActions = actions.value?.getBoundingClientRect();
  animations.forEach(animation => animation.cancel());
  expanded.value = !expanded.value;
  await nextTick();
  if (
    request !== change ||
    !body.value ||
    !actions.value ||
    !before ||
    !previousActions ||
    before.width < 980 ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;
  const after = body.value.getBoundingClientRect();
  const nextActions = actions.value.getBoundingClientRect();
  const options = { duration: 180, easing: 'ease-out' };
  animations = [
    body.value.animate([{ height: `${before.height}px` }, { height: `${after.height}px` }], options),
    actions.value.animate(
      [
        { transform: `translate(${previousActions.x - nextActions.x}px, ${previousActions.y - nextActions.y}px)` },
        { transform: 'translate(0, 0)' }
      ],
      options
    )
  ];
}
onBeforeUnmount(() => animations.forEach(animation => animation.cancel()));
</script>

<template>
  <section class="panel search-panel">
    <header class="panel-heading">
      <span>{{ title }}</span>
      <span v-if="!expanded && advancedCount" class="advanced-count" role="status"
        >詳細条件 {{ advancedCount }} 件設定中</span
      >
    </header>
    <div ref="body" class="panel-body">
      <el-form label-position="top" @submit.prevent="$emit('search')">
        <div class="search-grid" :class="{ 'keyword-grid': layout === 'keyword' }">
          <div class="basic-fields"><slot /></div>
          <div v-if="$slots.advanced" v-show="expanded" :id="advancedId" class="advanced-fields">
            <slot name="advanced" />
          </div>
          <div ref="actions" class="search-actions">
            <el-button type="primary" native-type="submit" :loading="busy">検索</el-button>
            <el-button v-if="showReset" native-type="button" @click="$emit('reset')">リセット</el-button>
            <el-button
              v-if="$slots.advanced"
              class="expand-button"
              native-type="button"
              link
              type="primary"
              :aria-expanded="expanded"
              :aria-controls="advancedId"
              @click="toggleAdvanced"
            >
              {{ expanded ? '折りたたむ' : '展開' }} <span aria-hidden="true">{{ expanded ? '⌃' : '⌄' }}</span>
            </el-button>
          </div>
        </div>
      </el-form>
    </div>
  </section>
</template>

<style scoped>
.search-panel {
  container-type: inline-size;
}
.search-panel .panel-body {
  padding: 14px 18px;
  overflow: clip;
}
.search-panel > .panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
}
.search-grid {
  --first-track: minmax(140px, 1fr);
  --second-track: minmax(140px, 1fr);
  --third-track: minmax(140px, 1fr);
  display: grid;
  grid-template-columns: var(--first-track) var(--second-track) var(--third-track) 270px;
  gap: 12px 16px;
  align-items: end;
}
.search-grid:has(.basic-fields > .el-form-item:nth-child(2) .paired-inputs) {
  --second-track: minmax(220px, 1.25fr);
}
.search-grid:has(.basic-fields > .el-form-item:nth-child(2) .el-date-editor) {
  --second-track: minmax(270px, 1.5fr);
}
.search-grid:has(.basic-fields > .el-form-item:nth-child(3) .el-date-editor) {
  --third-track: minmax(270px, 1.5fr);
}
.keyword-grid {
  --first-track: minmax(260px, 1fr);
  --second-track: minmax(130px, 220px);
  --third-track: minmax(130px, 220px);
}
.basic-fields,
.advanced-fields {
  display: contents;
}
.search-grid :deep(.el-form-item) {
  min-width: 0;
  margin: 0;
}
.search-grid :deep(.el-form-item__label) {
  padding: 0;
  margin-bottom: 4px;
  line-height: 20px;
  height: auto;
}
.search-grid :deep(.el-form-item__content) {
  min-width: 0;
}
.search-grid :deep(.el-select),
.search-grid :deep(.el-date-editor) {
  width: 100%;
  min-width: 0;
}
.search-grid :deep(.paired-inputs) {
  display: flex;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.search-grid :deep(.paired-inputs > *) {
  flex: 1;
  min-width: 0;
}
.advanced-fields :deep(.el-form-item:first-child) {
  grid-column: 1;
}
.search-grid:has(.advanced-fields > .el-form-item:nth-child(2):last-child)
  .advanced-fields
  :deep(.el-form-item:first-child) {
  grid-column: 1 / span 2;
}
.search-actions {
  grid-column: -2 / -1;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.search-actions :deep(.el-button) {
  flex-shrink: 0;
}
.search-actions :deep(.el-button:first-child) {
  min-width: 78px;
}
.search-actions .expand-button {
  width: 88px;
  height: 32px;
}
.search-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.advanced-count {
  font-size: 12px;
  font-weight: 400;
  color: #647995;
  line-height: 20px;
}
@container (max-width:980px) {
  .search-grid {
    grid-template-columns: var(--first-track) var(--second-track) minmax(270px, 1.3fr);
  }
}
@container (max-width:760px) {
  .search-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (max-width:600px) {
  .search-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .search-grid:has(.advanced-fields > .el-form-item:nth-child(2):last-child)
    .advanced-fields
    :deep(.el-form-item:first-child) {
    grid-column: 1;
  }
}
@media (max-width: 640px) {
  .search-panel .panel-body {
    padding: 12px;
  }
}
@media print {
  .search-panel {
    display: none;
  }
}
</style>
