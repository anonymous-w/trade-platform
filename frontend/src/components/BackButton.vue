<script setup lang="ts">
/** The one back button used on every page: left arrow + label, shown at the right end of the page title row. */
withDefaults(defineProps<{ label?: string; disabled?: boolean }>(), { label: '戻る', disabled: false });
defineEmits<{ click: [] }>();
</script>
<template>
  <el-button class="page-back-button" :disabled="disabled" @click="$emit('click')"
    ><svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="m8 5-5 5 5 5M3 10h13"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      /></svg
    ><span>{{ label }}</span></el-button
  >
</template>
<style scoped>
.page-back-button svg {
  width: 16px;
  height: 16px;
  margin-right: 6px;
  flex-shrink: 0;
}
</style>
