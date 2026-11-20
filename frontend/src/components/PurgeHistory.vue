<script setup lang="ts">
import TableHorizontalScroll from './TableHorizontalScroll.vue';
import { ref, watch } from 'vue';
import { api, errorMessage } from '../api/http';
const props = defineProps<{ type: string; keyword: string; revision: number }>(),
  open = ref<string[]>([]),
  rows = ref<any[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false),
  failure = ref(''),
  dialog = ref(false),
  events = ref<any[]>([]),
  title = ref(''),
  eventFailure = ref(''),
  eventBusy = ref(false);
const labels: Record<string, string> = {
    source: 'パッキングリスト',
    'invoice-source': 'インボイス',
    registration: '手入力',
    deadline: '5年間監視'
  },
  actions: Record<string, string> = { UPDATE: '編集', DELETE: '削除', RESTORE: '復元', PURGE: '完全削除' };
let sequence = 0,
  eventSequence = 0;
function date(value: unknown) {
  if (!value) return '—';
  const d = new Date(String(value));
  return Number.isNaN(d.getTime())
    ? '—'
    : new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short' }).format(d);
}
async function load() {
  if (!open.value.length) return;
  const current = ++sequence;
  busy.value = true;
  failure.value = '';
  try {
    const q = new URLSearchParams({ type: props.type, keyword: props.keyword, page: String(page.value - 1) });
    const data = await api<any>('/business-records/purge-history?' + q);
    if (current === sequence) {
      rows.value = data.rows;
      total.value = data.total;
    }
  } catch (e) {
    if (current === sequence) failure.value = errorMessage(e);
  } finally {
    if (current === sequence) busy.value = false;
  }
}
async function history(row: any) {
  const current = ++eventSequence;
  title.value = '操作履歴 · ' + (row.contract_no || '—');
  events.value = [];
  eventFailure.value = '';
  dialog.value = true;
  eventBusy.value = true;
  try {
    const data = await api<any[]>(`/business-records/${row.kind}/${row.record_id}/history`);
    if (current === eventSequence) events.value = data;
  } catch (e) {
    if (current === eventSequence) eventFailure.value = errorMessage(e);
  } finally {
    if (current === eventSequence) eventBusy.value = false;
  }
}
watch(
  () => [props.type, props.keyword, props.revision],
  () => {
    page.value = 1;
    void load();
  }
);
</script>
<template>
  <el-collapse v-model="open" class="purge-history management-history" @change="load"
    ><el-collapse-item title="完全削除の履歴" name="history"
      ><template v-if="open.length"
        ><el-alert v-if="failure" :title="failure" type="error" :closable="false" /><TableHorizontalScroll
          class="business-table-wrap"
          ><el-table :data="rows" v-loading="busy" border empty-text="完全削除の履歴はありません"
            ><el-table-column label="区分" min-width="150"
              ><template #default="s">{{ labels[s.row.kind] }}</template></el-table-column
            ><el-table-column prop="contract_no" label="契約番号" min-width="130" /><el-table-column
              prop="equipment_name"
              label="設備・商品名"
              min-width="200"
              show-overflow-tooltip
            /><el-table-column label="取込元" min-width="220"
              ><template #default="s"
                ><span v-if="s.row.file_name"
                  >{{ s.row.file_name }}{{ s.row.source_row ? ' · Excel ' + s.row.source_row + ' 行' : '' }}</span
                ><span v-else>—</span></template
              ></el-table-column
            ><el-table-column label="完全削除日時" min-width="175"
              ><template #default="s">{{ date(s.row.changed_at) }}</template></el-table-column
            ><el-table-column prop="changed_by" label="操作者" min-width="130" /><el-table-column
              label="操作"
              width="90"
              fixed="right"
              ><template #default="s"
                ><el-button size="small" @click="history(s.row)">履歴</el-button></template
              ></el-table-column
            ></el-table
          ></TableHorizontalScroll
        >
        <div class="history-footer">
          <el-button v-if="failure" @click="load">再試行</el-button
          ><el-pagination
            v-model:current-page="page"
            :total="total"
            :page-size="20"
            :pager-count="5"
            layout="total,prev,pager,next"
            @current-change="load"
          /></div></template></el-collapse-item></el-collapse
  ><el-dialog
    v-model="dialog"
    :title="title"
    width="min(760px,94vw)"
    top="8vh"
    append-to-body
    class="purge-history-dialog"
    ><el-alert v-if="eventFailure" :title="eventFailure" type="error" :closable="false" /><TableHorizontalScroll
      class="business-table-wrap"
      ><el-table :data="events" v-loading="eventBusy" border empty-text="操作履歴はありません"
        ><el-table-column label="操作" min-width="95"
          ><template #default="s">{{ actions[s.row.action] || '—' }}</template></el-table-column
        ><el-table-column label="日時" min-width="175"
          ><template #default="s">{{ date(s.row.changed_at) }}</template></el-table-column
        ><el-table-column prop="changed_by" label="操作者" min-width="120" /><el-table-column
          prop="record_version"
          label="版"
          width="70" /></el-table></TableHorizontalScroll
    ><template #footer><el-button @click="dialog = false">閉じる</el-button></template></el-dialog
  >
</template>
<style scoped>
.purge-history {
  margin-top: 22px;
}
.purge-history :deep(.el-collapse-item__header) {
  padding: 0 16px;
  font-weight: 600;
  color: var(--app-brand);
}
.purge-history :deep(.el-collapse-item__content) {
  padding: 16px;
}
.history-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.history-footer .el-pagination {
  max-width: 100%;
}
</style>
<style>
.purge-history-dialog.el-dialog {
  max-height: 84vh;
  display: flex;
  flex-direction: column;
}
.purge-history-dialog > .el-dialog__body {
  min-height: 0;
  overflow: auto;
}
</style>
