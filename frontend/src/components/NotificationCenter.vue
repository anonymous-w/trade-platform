<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage, user } from '../api/http';
type Notice = {
  id: number;
  type: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  link?: string | null;
};
const router = useRouter();
/** Mark the notice read and, when it has a target, open that record or list. */
async function openNotice(item: Notice) {
  await read(item);
  if (!item.link) return;
  opened.value = false;
  await router.push(item.link);
}
const opened = ref(false),
  unread = ref(0),
  readCount = ref(0),
  rows = ref<Notice[]>([]),
  more = ref(false),
  loading = ref(false),
  saving = ref(false),
  error = ref('');
type Counts = { unreadCount: number; readCount?: number };
function counts(data: Counts) {
  unread.value = data.unreadCount;
  readCount.value = data.readCount ?? rows.value.filter(row => !!row.readAt).length;
}
const labels: Record<string, string> = {
  FILE_UPLOAD: 'ファイルアップロード',
  DATA_IMPORT: 'データ取込み',
  DATA_UPDATE: 'データ更新',
  DATA_DELETE: 'データ削除',
  OPERATION_FAILED: '操作失敗',
  DEADLINE: '期限のお知らせ'
};
let timer: ReturnType<typeof setInterval> | undefined,
  disposed = false,
  generation = 0;
async function refresh(append = false) {
  if (loading.value || disposed || !user.value) return;
  const current = generation;
  loading.value = true;
  error.value = '';
  try {
    const before = append && rows.value.length ? `&before=${rows.value[rows.value.length - 1].id}` : '';
    const data = await api<{ rows: Notice[]; hasMore: boolean } & Counts>('/notifications?size=20' + before);
    if (disposed || current !== generation) return;
    rows.value = append ? [...rows.value, ...data.rows] : data.rows;
    more.value = data.hasMore;
    counts(data);
  } catch (e) {
    if (!disposed && current === generation) error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
async function poll() {
  if (disposed || !user.value || document.hidden || loading.value || saving.value) return;
  const current = generation;
  try {
    const data = await api<Counts>('/notifications/unread-count');
    if (disposed || current !== generation) return;
    const changed = unread.value !== data.unreadCount || readCount.value !== (data.readCount ?? readCount.value);
    counts(data);
    if (opened.value && changed) await refresh();
  } catch (e) {
    if (opened.value && !disposed && current === generation) error.value = errorMessage(e);
  }
}
async function read(item?: Notice) {
  if (saving.value || loading.value || item?.readAt) return;
  generation++;
  saving.value = true;
  error.value = '';
  try {
    await api(item ? `/notifications/${item.id}/read` : '/notifications/read-all', { method: 'POST' });
    if (disposed) return;
    const now = new Date().toISOString();
    rows.value = rows.value.map(row => (!item || row.id === item.id ? { ...row, readAt: row.readAt || now } : row));
    const data = await api<Counts>('/notifications/unread-count');
    if (!disposed) counts(data);
  } catch (e) {
    if (!disposed) error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function remove(item?: Notice) {
  if (saving.value || loading.value || (!item && !readCount.value)) return;
  generation++;
  saving.value = true;
  error.value = '';
  try {
    await api(item ? `/notifications/${item.id}` : '/notifications/read', { method: 'DELETE' });
    if (disposed) return;
    const removed = rows.value.filter(row => (item ? row.id === item.id : !!row.readAt));
    rows.value = rows.value.filter(row => !removed.includes(row));
    unread.value = Math.max(0, unread.value - removed.filter(row => !row.readAt).length);
    readCount.value = Math.max(0, readCount.value - removed.filter(row => !!row.readAt).length);
    await refresh();
  } catch (e) {
    if (!disposed) error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function visible() {
  if (!document.hidden) void poll();
}
function date(value: string) {
  return new Date(value).toLocaleString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}
watch(opened, value => {
  if (value && !saving.value) void refresh();
});
onMounted(() => {
  void poll();
  timer = setInterval(poll, 30000);
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('business-operation-complete', poll);
  window.addEventListener('business-operation-failed', poll);
});
onBeforeUnmount(() => {
  disposed = true;
  clearInterval(timer);
  document.removeEventListener('visibilitychange', visible);
  window.removeEventListener('business-operation-complete', poll);
  window.removeEventListener('business-operation-failed', poll);
});
</script>
<template>
  <el-popover
    v-model:visible="opened"
    trigger="click"
    placement="bottom-end"
    :width="380"
    popper-class="notification-popover"
  >
    <template #reference>
      <el-button
        class="notification-bell"
        :aria-label="`通知：未読 ${unread} 件`"
        :aria-expanded="opened"
        aria-haspopup="dialog"
      >
        <el-badge :value="unread" :max="99" :hidden="unread === 0">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          >
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
            <path d="M10 21h4" />
          </svg>
        </el-badge>
      </el-button>
    </template>
    <section aria-label="通知センター" @keydown.esc="opened = false">
      <div class="notification-heading">
        <strong>通知</strong>
        <div class="notification-tools">
          <el-button link type="primary" :disabled="!unread || saving || loading" @click="read()">すべて既読</el-button
          ><el-button link :disabled="!readCount || saving || loading" @click="remove()">既読を削除</el-button>
        </div>
      </div>

      <div v-if="error" role="alert" class="notification-error">
        {{ error }} <el-button link @click="refresh()">再試行</el-button>
      </div>
      <div class="notification-list" :aria-busy="loading || saving">
        <p v-if="!rows.length && !error" class="notification-empty">
          {{ loading ? '読み込み中…' : '通知はありません' }}
        </p>
        <article v-for="item in rows" :key="item.id" class="notification-item" :class="{ unread: !item.readAt }">
          <button type="button" class="notification-content" :disabled="saving || loading" @click="openNotice(item)">
            <span class="notification-meta"
              ><strong>{{ labels[item.type] || item.type }}</strong
              ><span>{{ item.readAt ? '既読' : '未読' }}</span></span
            >
            <span class="notification-message">{{ item.message }}</span>
            <span class="notification-foot"
              ><time :datetime="item.createdAt">{{ date(item.createdAt) }}</time
              ><span v-if="item.link" class="notification-open">開く ›</span></span
            >
          </button>
          <el-button
            class="notification-delete"
            text
            circle
            :disabled="saving || loading"
            aria-label="通知を削除"
            title="削除"
            @click.stop="remove(item)"
            ><svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 6h16M9 3h6l1 3H8l1-3ZM6 6l1 15h10l1-15M10 10v7M14 10v7"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
          ></el-button>
        </article>
        <el-button v-if="more" class="notification-more" :loading="loading" :disabled="saving" @click="refresh(true)"
          >以前の通知を表示</el-button
        >
      </div>
    </section>
  </el-popover>
</template>
<style scoped>
.notification-bell {
  width: 40px;
  padding: 8px;
  color: #244563;
}
.notification-bell svg {
  display: block;
}
.notification-heading,
.notification-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.notification-heading {
  font-size: 16px;
}
.notification-list {
  max-height: min(480px, 65vh);
  overflow-y: auto;
}
.notification-item {
  width: 100%;
  text-align: left;
  background: #fff;
  border: 0;
  border-bottom: 1px solid #e8edf3;
  color: #334155;
  font: inherit;
}
.notification-item:hover,
.notification-item:focus-visible {
  background: #edf4fc;
}
.notification-item.unread {
  background: #f0f7ff;
  border-left: 3px solid #409eff;
}
.notification-meta {
  font-size: 12px;
}
.notification-meta > span {
  color: #64748b;
  white-space: nowrap;
}
.notification-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.notification-open {
  font-size: var(--text-xs);
  color: var(--app-primary);
}
.notification-message {
  display: block;
  margin: 7px 0;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.notification-item time {
  font-size: 12px;
  color: #64748b;
}
.notification-empty {
  padding: 24px 0;
  text-align: center;
  color: #64748b;
}
.notification-error {
  color: #b42318;
  line-height: 1.6;
}
.notification-more {
  display: block;
  margin: 12px auto;
}

.notification-heading {
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--app-border);
}
.notification-tools {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}
.notification-tools > .el-button {
  margin: 0;
  font-size: 13px;
}
.notification-item {
  display: flex;
  align-items: flex-start;
  padding: 0;
  cursor: default;
}
.notification-item.unread {
  border-left-color: var(--app-primary);
  padding-left: 0;
}
.notification-content {
  flex: 1;
  min-width: 0;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 12px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.notification-content:focus-visible {
  outline: 2px solid var(--app-primary);
  outline-offset: -3px;
  border-radius: 6px;
}
.notification-delete {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  margin: 8px 6px 0 0;
  color: var(--app-secondary);
}
.notification-delete:hover {
  color: var(--app-danger, #c24141);
  background: #fff1f1;
}
.notification-content:disabled {
  cursor: default;
}
.notification-list {
  padding-top: 4px;
}
@media (max-width: 400px) {
  .notification-heading {
    gap: 8px;
  }
  .notification-tools {
    gap: 10px;
  }
}
</style>
<style>
.notification-popover {
  max-width: calc(100vw - 24px);
  box-sizing: border-box;
}
</style>
