<script setup lang="ts">
import NavigationProgress from './components/NavigationProgress.vue';
import ja from 'element-plus/es/locale/lang/ja';
</script>
<template>
  <el-config-provider :locale="ja" :message="{ max: 3, grouping: true }"
    ><NavigationProgress /><router-view
  /></el-config-provider>
</template>
