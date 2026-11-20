<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { user } from '../api/http';
const props = defineProps<{ scope: 'exports' | 'monitor' }>(),
  router = useRouter();
// Shown in the page title row. List pages are kept alive, so withdraw the teleported
// button whenever the page is deactivated; otherwise it would remain on other pages.
const ready = ref(false);
onMounted(() => {
  ready.value = true;
});
onActivated(() => {
  ready.value = true;
});
onDeactivated(() => {
  ready.value = false;
});
onBeforeUnmount(() => {
  ready.value = false;
});
</script>
<template>
  <Teleport v-if="ready && user?.roles.includes('ROLE_ADMIN')" to="#page-header-actions">
    <el-button
      class="deleted-records-link"
      @click="router.push({ path: '/exports/deleted', query: { scope: props.scope } })"
      ><svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M3 5h14M8 2.5h4l1 2.5H7l1-2.5ZM5 5l.7 12h8.6L15 5M8 8v6M12 8v6"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      ><span>削除済みデータ</span></el-button
    >
  </Teleport>
</template>
<style scoped>
.deleted-records-link {
  flex-shrink: 0;
  min-height: 36px;
  border-radius: 8px;
  color: var(--app-secondary);
  font-family: var(--app-font);
}
.deleted-records-link svg {
  width: 16px;
  height: 16px;
  margin-right: 7px;
}
@media (max-width: 640px) {
  .deleted-records-link {
    font-size: 0.8125rem;
    min-height: 32px;
  }
}
@media print {
  .deleted-records-link {
    display: none;
  }
}
</style>
