<script setup lang="ts">
import NavigationProgress from './components/NavigationProgress.vue';
import ja from 'element-plus/es/locale/lang/ja';
// Element Plus's Japanese pack leaves the sortable-header button label in English ("Sort by {column}").
const locale = { ...ja, el: { ...ja.el, table: { ...ja.el.table, sortLabel: '{column}で並べ替え' } } };
</script>
<template>
  <el-config-provider :locale="locale" :message="{ max: 3, grouping: true }"
    ><NavigationProgress /><router-view
  /></el-config-provider>
</template>
