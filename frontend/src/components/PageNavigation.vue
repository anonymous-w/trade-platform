<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { usePageNavigation } from '../composables/pageNavigation';

const route = useRoute();
const { moduleTitle, listTarget } = usePageNavigation();
const parentPath = computed(() => ({
  path: route.path.replace(/\/(documents|edit)$/, ''),
  query:
    route.query.from === 'registration'
      ? { from: 'registration', ...(route.query.type ? { type: String(route.query.type) } : {}) }
      : undefined
}));
</script>

<template>
  <div class="page-navigation">
    <nav aria-label="現在の位置">
      <el-breadcrumb separator="/">
        <el-breadcrumb-item to="/home">ホーム</el-breadcrumb-item>
        <el-breadcrumb-item v-if="!route.meta.listPage && moduleTitle" :to="listTarget()">{{
          moduleTitle
        }}</el-breadcrumb-item>
        <el-breadcrumb-item v-else-if="route.meta.listPage"
          ><span aria-current="page">{{ moduleTitle }}</span></el-breadcrumb-item
        >
        <el-breadcrumb-item v-if="route.meta.parentTitle" :to="parentPath">{{
          route.meta.parentTitle
        }}</el-breadcrumb-item>
        <el-breadcrumb-item v-if="!route.meta.listPage"
          ><span aria-current="page">{{ route.meta.pageTitle }}</span></el-breadcrumb-item
        >
      </el-breadcrumb>
    </nav>
    <div class="page-heading-row">
      <h1 class="module-title">{{ route.meta.listPage ? moduleTitle : route.meta.pageTitle }}</h1>
      <div id="page-header-actions" />
    </div>
  </div>
</template>
<style scoped>
.page-heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 12px;
  min-width: 0;
}
.page-heading-row .module-title {
  margin: 0 !important;
  min-width: 0;
}
#page-header-actions {
  margin-left: auto;
  max-width: 100%;
}
#page-header-actions:empty {
  display: none;
}
</style>
