<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CollapsiblePanel from './CollapsiblePanel.vue';
import { api, errorMessage, query } from '../api/http';
import { displayValue } from '../api/display';
import { deadlineLabel, deadlineTagTypes, type DeadlineStatus } from '../deadlineStatus';

/** Records with exactly the same contract number. A reference list only: no link is inferred or stored. */
const props = defineProps<{ contract: string | null | undefined; kind: string; id: string | number }>();
type Row = {
  kind: string;
  id: number;
  title: string | null;
  model: string | null;
  detail: string | null;
  deadline_status?: string;
};
type Group = { key: 'invoice' | 'packing' | 'monitor'; label: string; total: number; rows: Row[] };
const groups = ref<Group[]>([]),
  shown = ref(5),
  busy = ref(false),
  failure = ref('');
// Types without any record are left out; the whole block disappears when nothing matches.
const visible = computed(() => groups.value.filter(g => g.total > 0)),
  summary = computed(() => visible.value.map(g => `${g.label} ${g.total}`).join(' ・ '));

const detailPath = (row: Row) =>
  row.kind === 'deadline' ? `/monitor/${row.id}` : `/exports/results/${row.kind}/${row.id}`;
const listPath = (key: Group['key'], contract: string) =>
  key === 'monitor'
    ? { path: '/monitor', query: { contract } }
    : { path: '/exports', query: { type: key === 'invoice' ? 'invoice' : 'packing', contract } };

async function load() {
  const contract = (props.contract || '').trim();
  groups.value = [];
  failure.value = '';
  if (!contract) return;
  busy.value = true;
  try {
    const data = await api<{ groups: Group[]; shown: number }>(
      '/related-records?' + query({ contract, kind: props.kind, id: props.id })
    );
    groups.value = Array.isArray(data.groups) ? data.groups : [];
    shown.value = data.shown;
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
watch(() => [props.contract, props.kind, props.id], load, { immediate: true });
</script>
<template>
  <CollapsiblePanel
    v-if="(contract || '').trim() && (failure || visible.length)"
    class="related-records"
    title="同じ契約番号の資料"
    :meta="summary"
  >
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <div v-else class="related-groups" :style="{ '--related-columns': visible.length }">
      <div v-for="g in visible" :key="g.key" class="related-group">
        <div class="related-group-head">
          <h3>{{ g.label }}</h3>
          <span class="related-count">{{ g.total }} 件</span>
          <router-link v-if="g.total > g.rows.length" class="related-all" :to="listPath(g.key, (contract || '').trim())"
            >一覧で見る（{{ g.total }} 件）</router-link
          >
        </div>
        <ul>
          <li v-for="row in g.rows" :key="row.kind + row.id">
            <router-link :to="detailPath(row)" class="related-link">
              <span class="related-title">{{ displayValue(row.title) }}</span>
              <span class="related-meta">{{ [row.model, row.detail].filter(Boolean).join(' ・ ') || '—' }}</span>
            </router-link>
            <el-tag
              v-if="row.deadline_status && row.deadline_status !== 'NONE'"
              :type="deadlineTagTypes[row.deadline_status as DeadlineStatus]"
              size="small"
              >{{ deadlineLabel(row.deadline_status) }}</el-tag
            >
            <el-tag v-if="row.kind === 'registration'" size="small" type="info">手入力</el-tag>
          </li>
        </ul>
      </div>
    </div>
  </CollapsiblePanel>
</template>
<style scoped>
.related-groups {
  display: grid;
  grid-template-columns: repeat(var(--related-columns, 3), minmax(0, 1fr));
  gap: 16px;
}
.related-group {
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
}
.related-group-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-bottom: 8px;
}
.related-group-head h3 {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--app-brand);
}
.related-count {
  font-size: var(--text-xs);
  color: var(--app-secondary);
  font-variant-numeric: tabular-nums;
}
.related-all {
  margin-left: auto;
  font-size: var(--text-xs);
}
.related-group ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.related-group li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  border-top: 1px solid var(--app-divider);
}
.related-link {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  text-decoration: none;
}
.related-title {
  font-size: var(--text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.related-meta {
  font-size: var(--text-xs);
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.related-link:hover .related-title {
  text-decoration: underline;
}
@media (max-width: 1100px) {
  .related-groups {
    grid-template-columns: 1fr;
  }
}
@media print {
  .related-records {
    display: none;
  }
}
</style>
