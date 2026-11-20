<script setup lang="ts">
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import { download, errorMessage } from '../api/http';
const props = defineProps<{ record: any }>();
const name = computed(() => props.record.source_file_name || props.record.file_name);
const batch = computed(() => props.record.source_batch_id);
async function original() {
  if (!batch.value) return;
  const path =
    props.record.kind === 'invoice-source'
      ? `/imports/invoices/batches/${batch.value}/file`
      : props.record.kind === 'source'
        ? `/imports/packing/batches/${batch.value}/file`
        : props.record.permit_id
          ? `/imports/deadlines/${batch.value}/file`
          : '';
  if (!path) return;
  try {
    await download(path, name.value);
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
</script>
<template>
  <div v-if="name" class="source-provenance">
    <button class="source-file" type="button" :title="name" @click="original">{{ name }}</button><span
      class="source-line"
      :title="record.source_sheet_name"
      >取込管理番号：{{ batch }} · Excel {{ record.source_row }} 行</span
    >
  </div>
  <span v-else>—</span>
</template>
<style scoped>
.source-provenance {
  min-width: 0;
  line-height: 1.5;
}
.source-file {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: inherit;
  font-size: 0.75rem;
  color: var(--app-primary);
  border: 0;
  padding: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.source-file:hover {
  text-decoration: underline;
}
.source-line {
  display: block;
  font-size: 0.75rem;
  color: var(--app-secondary);
  white-space: nowrap;
}
</style>
