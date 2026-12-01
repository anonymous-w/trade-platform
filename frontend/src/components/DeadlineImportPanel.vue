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
  Paged,
  SimilarPermit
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
// Rows of a saved contract whose identifying fields differ have no default: a person decides.
const undecided = computed(() => (preview.value?.rows || []).filter(r => !r.action).length);
// Saved records whose source values the file changes: update all / skip all (administrators).
const changedRows = computed(() => (preview.value?.rows || []).filter(r => r.status === 'CHANGED'));
function setChanged(action: 'UPDATE' | 'SKIP') {
  for (const r of changedRows.value) r.action = action;
}
function changeText(c: { field: string; before: string; after: string }) {
  return `${c.field}：${c.before || '（空欄）'} → ${c.after || '（空欄）'}`;
}
function similarText(s: SimilarPermit, contract?: string) {
  const permits = [s.exportPermitNo, s.servicePermitNo].filter(Boolean).join(' / ') || '許可番号なし';
  // A contract number written differently ("snk-005" / "SNK005") is named.
  const written = contract !== undefined && s.contractNo !== contract ? `・契約番号「${s.contractNo}」` : '';
  return `管理番号 ${s.permitId}：${s.productName || '—'} ${s.modelNo || ''}（${permits}）${s.edited ? '・画面で修正あり' : ''}${s.manual ? '・画面で登録' : ''}${written}`;
}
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
    preview.value.errorCount > 0 ||
    undecided.value > 0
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
          v-if="preview.changedCount"
          :title="
            canUpdate
              ? `登録済みの記録のうち ${preview.changedCount} 件は、今回のExcelで内容が変わっています（期限日・完了日など）。初期値は「原資料を更新」です。画面で修正した項目は、更新後も画面の値が優先されます。`
              : `登録済みの記録のうち ${preview.changedCount} 件は、今回のExcelで内容が変わっています。既存記録の更新には管理者権限が必要です。管理者に取込みを依頼してください。`
          "
          :type="canUpdate ? 'info' : 'warning'"
          :closable="false"
          show-icon
          ><div v-if="canUpdate" class="bulk-actions">
            <el-button size="small" :disabled="busy" @click="setChanged('UPDATE')">変更ありを全て更新</el-button
            ><el-button size="small" :disabled="busy" @click="setChanged('SKIP')">変更ありを全てスキップ</el-button>
          </div></el-alert
        ><el-alert
          v-if="preview.similarCount"
          :title="`同じ契約番号（表記の違いを含む）の既存記録があり、契約番号の表記・商品名・型番・許可番号のいずれかが異なる行が ${preview.similarCount} 件あります。別の記録として追加するか、既存記録の修正版として更新するか（管理者）を各行で選択してください。`"
          :type="undecided ? 'warning' : 'success'"
          :closable="false"
          show-icon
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
          ><el-table-column label="既存記録" min-width="240"
            ><template #default="s"
              ><span v-if="s.row.existingId && s.row.existingDeleted" class="existing-note"
                >削除済みの記録（管理番号
                {{
                  s.row.existingId
                }}）。Excelから追加・更新はできません。必要なら削除済みデータから復元してください</span
              ><span v-else-if="s.row.existingId && s.row.existingManual" class="existing-note"
                >画面で登録した記録（管理番号 {{ s.row.existingId }}）。Excelからは更新できません</span
              ><template v-else-if="s.row.existingId && s.row.status === 'CHANGED'"
                ><span>登録済み（管理番号 {{ s.row.existingId }}）・内容に変更あり</span>
                <ul class="change-list">
                  <li v-for="(c, i) in s.row.changes || []" :key="i">{{ changeText(c) }}</li>
                </ul></template
              ><span v-else-if="s.row.existingId">登録済み（管理番号 {{ s.row.existingId }}）・変更なし</span>
              <ul v-else-if="s.row.similar?.length" class="similar-list">
                <li v-for="item in s.row.similar" :key="item.permitId">
                  {{ similarText(item, s.row.data?.contractNo) }}
                </li>
              </ul>
              <span v-else>なし（新規）</span></template
            ></el-table-column
          ><el-table-column label="取込方法" width="190"
            ><template #default="s"
              ><el-select
                v-model="s.row.action"
                :disabled="busy || s.row.invalid"
                placeholder="選択してください"
                :aria-label="`Excel ${s.row.data.sourceRow}行の取込方法`"
                ><el-option v-if="!s.row.existingId" label="新規追加" value="ADD" /><el-option
                  v-if="s.row.existingId && canUpdate"
                  label="原資料を更新"
                  value="UPDATE"
                  :disabled="s.row.existingDeleted || s.row.existingManual" /><template
                  v-if="!s.row.existingId && canUpdate"
                  ><el-option
                    v-for="item in s.row.similar || []"
                    :key="item.permitId"
                    :label="`管理番号 ${item.permitId} を更新`"
                    :value="`UPDATE:${item.permitId}`"
                    :disabled="item.manual" /></template
                ><el-option label="スキップ" value="SKIP" /></el-select></template></el-table-column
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
          ><span v-if="undecided" class="undecided">取込方法が未選択の行が {{ undecided }} 件あります</span
          ><el-button
            type="primary"
            :disabled="!ack || preview.canImport === false || preview.errorCount > 0 || undecided > 0"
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
.undecided {
  color: var(--el-color-warning-dark-2);
  font-size: var(--text-sm);
}
.change-list {
  margin: 4px 0 0;
  padding-left: 1.1em;
  line-height: 1.6;
  color: var(--el-color-warning-dark-2, #a86b00);
}
.existing-note {
  color: var(--el-text-color-secondary, #6b7785);
}
.bulk-actions {
  margin-top: 8px;
}
.similar-list {
  margin: 0;
  padding-left: 1.1em;
  line-height: 1.6;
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
