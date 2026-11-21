<script setup lang="ts">
import { ref, useId } from 'vue';

/** A detail-page panel whose body is hidden until its title is clicked. */
const props = withDefaults(defineProps<{ title: string; meta?: string; open?: boolean }>(), {
  meta: '',
  open: false
});
const opened = ref(props.open),
  bodyId = useId();
</script>
<template>
  <section class="panel collapsible-panel" :class="{ 'is-open': opened }">
    <header class="panel-heading collapsible-heading">
      <h2>
        <button type="button" :aria-expanded="opened" :aria-controls="bodyId" @click="opened = !opened">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="m7 4 6 6-6 6"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="collapsible-title">{{ title }}</span>
          <span v-if="meta" class="collapsible-meta" aria-hidden="true">{{ meta }}</span>
        </button>
      </h2>
    </header>
    <div v-show="opened" :id="bodyId" class="panel-body"><slot /></div>
  </section>
</template>
<style scoped>
.collapsible-heading {
  padding: 0;
}
.collapsible-panel:not(.is-open) .collapsible-heading {
  border-bottom: 0;
}
.collapsible-heading h2 {
  margin: 0;
  font: inherit;
  color: inherit;
}
.collapsible-heading button {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 14px 20px;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.collapsible-heading button:hover .collapsible-title {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.collapsible-heading button:focus-visible {
  outline: 2px solid var(--app-primary);
  outline-offset: -2px;
}
.collapsible-heading svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  transition: transform 0.15s ease;
}
.is-open .collapsible-heading svg {
  transform: rotate(90deg);
}
.collapsible-meta {
  margin-left: 4px;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--app-secondary);
  font-variant-numeric: tabular-nums;
}
@media (max-width: 640px) {
  .collapsible-heading button {
    padding: 12px 16px;
  }
}
</style>
