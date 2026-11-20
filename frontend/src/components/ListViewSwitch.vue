<script setup lang="ts">
import type { ListView } from '../composables/listView';
defineProps<{ modelValue: ListView }>();
defineEmits<{ 'update:modelValue': [value: ListView] }>();
</script>
<template>
  <el-radio-group
    :model-value="modelValue"
    size="small"
    class="list-view-switch"
    aria-label="一覧の表示形式"
    @update:model-value="$emit('update:modelValue', $event as ListView)"
  >
    <el-radio-button value="card">カード</el-radio-button>
    <el-radio-button value="table">表</el-radio-button>
  </el-radio-group>
</template>
