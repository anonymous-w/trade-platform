<script setup lang="ts">
import { navigationVisible } from '../composables/navigationProgress';
</script>
<template>
  <div v-if="navigationVisible" class="navigation-progress" role="status" aria-label="ページを読み込んでいます">
    <span aria-hidden="true" />
  </div>
</template>
<style scoped>
.navigation-progress {
  position: fixed;
  inset: 0 0 auto;
  height: 3px;
  z-index: 3000;
  overflow: hidden;
  background: #dce5f3;
  pointer-events: none;
}
.navigation-progress span {
  display: block;
  height: 100%;
  width: 35%;
  background: var(--app-primary);
  animation: navigation-travel 1.1s ease-in-out infinite;
}
@keyframes navigation-travel {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(390%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .navigation-progress span {
    width: 100%;
    animation: none;
    background: var(--app-primary);
  }
}
</style>
