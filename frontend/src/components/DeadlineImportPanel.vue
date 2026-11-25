<script setup lang="ts">
import { formatDateTime } from '../dateTime';
import { useDetailColumns } from '../composables/detailColumns';
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, errorMessage, user, download, canImportData } from '../api/http';
import { displayValue } from '../api/display';
import ImportFilePicker from './ImportFilePicker.vue';
import ImportPreviewSummary from './ImportPreviewSummary.vue';
import ImportReviewDialog from './ImportReviewDialog.vue';
import DeadlineSourceFields from './DeadlineSourceFields.vue';
import type {
  DeadlineImport,
  DeadlineImportResult,
  DeadlineImportRow,
  DeadlinePreview,
  DeadlinePreviewRow,
  Paged
} from '../api/types';
const detailColumns = useDetailColumns();
const router = useRouter(),
  canUpload = computed(canImportData),
  canUpdate = computed(() => user.value?.roles.includes('ROLE_ADMIN'));
const selected = ref<File | null>(null),
  preview = ref<DeadlinePreview | null>(null),
  busy = ref(false),
  ack = ref(false),
  result = ref<DeadlineImportResult | null>(null),
  history = ref<DeadlineImport[]>([]),
  historyTotal = ref(0),
  historyPage = ref(1),
  historyBusy = ref(false),
  details = ref<DeadlinePreviewRow | null>(null),
  logs = ref<DeadlineImportRow[] | null>(null);
// Import history is open by default so recent imports are visible without an extra click.
const historyExpanded = ref<string[]>(['history']);
const failure = ref(''),
  previewPage = ref(1),
  previewFilter = ref('all');
const previewRows = computed(() =>
  (preview.value?.rows || []).filter(
    r =>
      previewFilter.value === 'all' ||
      (previewFilter.value === 'review' && r.data.warnings?.length) ||
      (previewFilter.value === 'errors' && r.invalid)
  )
);
const visiblePreviewRows = computed(() =>
  previewRows.value.slice((previewPage.value - 1) * 20, previewPage.value * 20)
);
function choose(e: Event) {
  const input = e.target as HTMLInputElement;
  let file = input.files?.[0] || null;
  preview.value = null;
  ack.value = false;
  result.value = null;
  failure.value = '';
  if (file && (!/\.xlsx$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024)) {
    ElMessage.warning('10MB以下の .xlsx を選択してください');
    input.value = '';
    file = null;
  }
  selected.value = file;
}
async function parse() {
  if (!selected.value || busy.value) return;
  busy.value = true;
  ack.value = false;
  result.value = null;
  failure.value = '';
  try {
    const form = new FormData();
    form.append('file', selected.value);
    preview.value = await api('/imports/deadlines/preview', { method: 'POST', body: form });
    previewPage.value = 1;
    previewFilter.value = 'all';
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
async function save() {
  if (
    !selected.value ||
    !preview.value ||
    !ack.value ||
    busy.value ||
    preview.value.canImport === false ||
    preview.value.errorCount > 0
  )
    return;
  busy.value = true;
  failure.value = '';
  result.value = null;
  try {
    const form = new FormData();
    form.append('file', selected.value);
    form.append('previewToken', preview.value.previewToken);
    form.append('validationToken', preview.value.validationToken || '');
    form.append('acknowledgeReview', 'true');
    form.append(
      'decisions',
      JSON.stringify(Object.fromEntries(preview.value.rows.map(r => [r.data.sourceRow, r.action])))
    );
    result.value = await api('/imports/deadlines', { method: 'POST', body: form });
    preview.value = null;
    ack.value = false;
    ElMessage.success('取込み結果を保存しました');
    historyPage.value = 1;
    await loadHistory();
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
async function loadHistory() {
  historyBusy.value = true;
  try {
    const d = await api<Paged<DeadlineImport>>('/imports/deadlines/history?page=' + (historyPage.value - 1));
    history.value = d.rows;
    historyTotal.value = d.total;
  } catch (e) {
    ElMessage.error(errorMessage(e));
  } finally {
    historyBusy.value = false;
  }
}
async function file(row: DeadlineImport) {
  try {
    await download('/imports/deadlines/' + row.import_id + '/file', row.file_name);
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
async function showLogs(row: DeadlineImport) {
  try {
    logs.value = await api<DeadlineImportRow[]>('/imports/deadlines/' + row.import_id + '/rows');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
onMounted(loadHistory);
const actionLabels: Record<string, string> = { ADD: '追加', UPDATE: '更新', SKIP: 'スキップ', ERROR: 'エラー' };
</script>
<template>
  <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon style="margin-bottom: 18px" />

  <section v-if="canUpload" class="panel">
    <header class="panel-heading">期限管理表の取込み</header>
    <div class="panel-body">
      <p class="file-format">対象シート：期限管理表 · Excel（.xlsx） · 10MB以下</p>
      <div class="upload-row">
        <ImportFilePicker
          label="期限管理表Excel"
          accept=".xlsx"
          :file-name="selected?.name"
          :disabled="busy"
          @change="choose"
        /><el-button type="primary" :disabled="!selected" :loading="busy" @click="parse">プレビュー</el-button>
      </div>
      <template v-if="preview"
        ><ImportPreviewSummary :preview="preview" /><el-alert
          v-if="preview.alreadyImported && canUpdate"
          title="既存記録はスキップが初期値です。更新する場合は各行で明示的に選択してください。"
          type="info"
          :closable="false"
        /><el-tabs v-model="previewFilter" @tab-change="previewPage = 1"
          ><el-tab-pane label="案件" name="all" /><el-tab-pane
            :label="`要確認（${preview.reviewRows ?? 0}）`"
            name="review" /><el-tab-pane :label="`エラー（${preview.errorCount ?? 0}）`" name="errors"
        /></el-tabs>
        <el-table :data="visiblePreviewRows" border scrollbar-always-on
          ><el-table-column label="Excel行" width="90"
            ><template #default="s">{{ s.row.data.sourceRow }}〜{{ s.row.data.endRow }}</template></el-table-column
          ><el-table-column prop="data.contractNo" label="契約番号" width="120" /><el-table-column
            prop="data.productName"
            label="商品名"
            min-width="220" /><el-table-column prop="data.modelNo" label="型番" min-width="170" /><el-table-column
            label="確認"
            width="130"
            ><template #default="s"
              ><el-button size="small" @click="details = s.row">{{
                s.row.invalid ? 'エラー' : s.row.data.warnings.length ? '要確認' : '詳細'
              }}</el-button></template
            ></el-table-column
          ><el-table-column label="取込方法" width="150"
            ><template #default="s"
              ><el-select v-model="s.row.action" :disabled="busy || s.row.invalid"
                ><el-option v-if="!s.row.existingId" label="新規追加" value="ADD" /><el-option
                  v-if="s.row.existingId && canUpdate"
                  label="原資料を更新"
                  value="UPDATE" /><el-option label="スキップ" value="SKIP" /></el-select></template></el-table-column
        ></el-table>
        <el-pagination
          :pager-count="5"
          v-model:current-page="previewPage"
          :total="previewRows.length"
          :page-size="20"
          layout="total,prev,pager,next"
        />
        <div class="review-actions">
          <el-checkbox v-model="ack" :disabled="busy || preview.canImport === false || preview.errorCount > 0"
            >要確認事項・重複候補・各行の処理を確認しました</el-checkbox
          ><el-button
            type="primary"
            :disabled="!ack || preview.canImport === false || preview.errorCount > 0"
            :loading="busy"
            @click="save"
            >確認して保存</el-button
          >
        </div></template
      >
      <el-alert
        v-if="result"
        :title="`取込み結果　取込管理番号：${result.importId} ／ 登録 ${result.rowCount ?? result.added + result.updated} 件・契約 ${result.contractCount ?? '—'} 件・要確認 ${result.reviewRows ?? '—'} 件（追加 ${result.added}、更新 ${result.updated}、スキップ ${result.skipped}、エラー ${result.failed}）${result.duplicate ? '。既存の取込み履歴です。' : ''}`"
        :type="result.failed ? 'warning' : 'success'"
        :closable="false"
        style="margin-top: 16px"
      />
    </div>
  </section>
  <el-alert v-else title="取込権限がありません。管理者にお問い合わせください。" type="info" :closable="false" />
  <div v-if="result" class="actions" style="margin: 0 0 18px">
    <el-button type="primary" plain @click="router.push('/monitor?batch=' + result.importId)"
      >取込データの監視記録を確認</el-button
    >
  </div>
  <el-collapse v-model="historyExpanded" class="import-history"
    ><el-collapse-item title="取込み履歴" name="history"
      ><section v-if="historyExpanded.includes('history')" class="panel">
        <div class="panel-body">
          <el-table :data="history" v-loading="historyBusy" border
            ><el-table-column prop="file_name" label="元ファイル" min-width="220" /><el-table-column
              label="取込日時"
              min-width="150"
              ><template #default="s">{{ formatDateTime(s.row.created_at) }}</template></el-table-column
            ><el-table-column prop="added_count" label="追加" width="65" /><el-table-column
              prop="updated_count"
              label="更新"
              width="65"
            /><el-table-column prop="skipped_count" label="スキップ" width="85" /><el-table-column
              prop="failed_count"
              label="エラー"
              width="75"
            /><el-table-column label="操作" width="180"
              ><template #default="s"
                ><el-button size="small" @click="file(s.row)">元ファイル</el-button
                ><el-button size="small" @click="showLogs(s.row)">ログ</el-button></template
              ></el-table-column
            ></el-table
          ><el-pagination
            :pager-count="5"
            v-model:current-page="historyPage"
            :total="historyTotal"
            :page-size="20"
            layout="total,prev,pager,next"
            @current-change="loadHistory"
          />
        </div></section></el-collapse-item
  ></el-collapse>
  <ImportReviewDialog :open="!!details" title="解析結果・原文" @close="details = null"
    ><template v-if="details"
      ><el-alert
        v-if="details.conflict"
        title="同じ照合情報がファイル内に複数あります。自動統合せずエラー扱いにします。"
        type="error"
        :closable="false" /><el-alert
        v-for="(e, i) in details.data.errors"
        :key="'e' + i"
        :title="e"
        type="error"
        :closable="false" /><el-alert
        v-for="(w, i) in details.data.warnings"
        :key="i"
        :title="w"
        type="warning"
        :closable="false" /><el-descriptions :column="detailColumns" border style="margin: 16px 0"
        ><el-descriptions-item label="契約番号">{{ details.data.contractNo }}</el-descriptions-item
        ><el-descriptions-item label="許可日">{{ displayValue(details.data.permitDate) }}</el-descriptions-item
        ><el-descriptions-item label="有効期限">{{ displayValue(details.data.validUntil) }}</el-descriptions-item
        ><el-descriptions-item label="報告期限">{{
          displayValue(details.data.reportDueDate)
        }}</el-descriptions-item></el-descriptions
      ><el-table :data="details.data.years" border
        ><el-table-column prop="year" label="年度" width="65" /><el-table-column
          prop="dueDate"
          label="原票の期限"
          min-width="130"
        /><el-table-column prop="plannedDate" label="予定日（明記分）" min-width="130" /><el-table-column
          prop="completedDate"
          label="完了日（明記分）"
          min-width="130"
        /><el-table-column label="原文" min-width="250"
          ><template #default="s"
            ><div style="white-space: pre-wrap">{{ s.row.rawText }}</div></template
          ></el-table-column
        ></el-table
      ><el-collapse
        ><el-collapse-item title="取込み項目・元資料"
          ><DeadlineSourceFields :source="details.data" /></el-collapse-item></el-collapse></template
  ></ImportReviewDialog>
  <ImportReviewDialog :open="logs !== null" title="行別取込み履歴" return-label="閉じる" @close="logs = null"
    ><el-table :data="logs || []" border
      ><el-table-column prop="source_row" label="Excel行" /><el-table-column label="処理"
        ><template #default="s">{{ actionLabels[s.row.action] || s.row.action }}</template></el-table-column
      ><el-table-column label="契約番号"
        ><template #default="s">{{ JSON.parse(s.row.source_data).contractNo }}</template></el-table-column
      ><el-table-column label="エラー"
        ><template #default="s">{{ JSON.parse(s.row.source_data).errors.join('、') }}</template></el-table-column
      ></el-table
    ></ImportReviewDialog
  >
</template>
<style scoped>
.import-history {
  margin-top: 24px;
}
.import-history :deep(.el-collapse-item__header) {
  padding: 0 16px;
  font-weight: 600;
  color: var(--app-brand);
}
.import-history .panel {
  margin: 0;
  border: 0;
}
.upload-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.upload-row .el-button {
  margin-left: 0;
}
.review-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
}
.review-actions .el-checkbox {
  height: auto;
  white-space: normal;
  align-items: flex-start;
  margin-right: 0;
  max-width: 100%;
}
.review-actions :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.7;
}
.review-actions :deep(.el-checkbox__input) {
  margin-top: 5px;
}
.review-actions .el-button {
  margin-left: 0;
}
</style>
