<script setup lang="ts">
import { ref } from 'vue';
import { api, errorMessage } from '../api/http';
const props = defineProps<{ kind: string; id: string | number }>(),
  open = ref<string[]>([]),
  rows = ref<any[]>([]),
  failure = ref(''),
  busy = ref(false);
const actionLabels: Record<string, string> = { UPDATE: '編集', DELETE: '削除', RESTORE: '復元' };
async function load() {
  if (!open.value.length) return;
  busy.value = true;
  failure.value = '';
  try {
    rows.value = await api(`/business-records/${props.kind}/${props.id}/history`);
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <el-collapse v-model="open" class="record-history" @change="load"
    ><el-collapse-item title="変更履歴" name="history"
      ><el-alert v-if="failure" :title="failure" type="error" :closable="false" /><el-table
        :data="rows"
        v-loading="busy"
        border
        empty-text="変更履歴はありません"
        ><el-table-column label="操作" width="95"
          ><template #default="s">{{ actionLabels[s.row.action] }}</template></el-table-column
        ><el-table-column prop="changed_at" label="日時" min-width="200" /><el-table-column
          prop="changed_by"
          label="操作者"
          min-width="150" /><el-table-column prop="record_version" label="版" width="80" /></el-table></el-collapse-item
  ></el-collapse>
</template>
<style scoped>
.record-history {
  margin: 20px 0;
}
.record-history :deep(.el-collapse-item__header) {
  padding: 0 16px;
  font-weight: 600;
  color: var(--app-brand);
}
</style>
