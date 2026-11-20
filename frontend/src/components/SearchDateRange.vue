<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps<{ from: string; to: string }>();
const emit = defineEmits<{ 'update:from': [value: string]; 'update:to': [value: string] }>();
const range = computed<[string, string] | null>({
  get: (): [string, string] | null => (props.from || props.to ? [props.from, props.to] : null),
  set: (value: [string, string] | null) => {
    emit('update:from', value?.[0] ?? '');
    emit('update:to', value?.[1] ?? '');
  }
});
</script>
<template>
  <el-date-picker
    v-model="range"
    type="daterange"
    value-format="YYYY-MM-DD"
    format="YYYY/MM/DD"
    start-placeholder="開始日"
    end-placeholder="終了日"
    range-separator="〜"
    clearable
    unlink-panels
  />
</template>
