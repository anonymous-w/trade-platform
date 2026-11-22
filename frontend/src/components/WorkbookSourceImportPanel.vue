<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, download, errorMessage, query, canImportData } from '../api/http';
import ImportFilePicker from './ImportFilePicker.vue';
import ImportPreviewSummary from './ImportPreviewSummary.vue';
import WorkbookSourceRows from './WorkbookSourceRows.vue';
import type { ImportSaved, Paged, SourceRow, WorkbookBatch, WorkbookPreview } from '../api/types';
const props = defineProps<{ kind: 'packing' | 'invoice' }>(),
  router = useRouter();
const endpoint = computed(() => (props.kind === 'packing' ? '/imports/packing' : '/imports/invoices')),
  title = computed(() => (props.kind === 'packing' ? 'パッキングリスト集計' : 'インボイス集計'));
const canUpload = computed(canImportData);
const file = ref<File | null>(null),
  preview = ref<WorkbookPreview | null>(null),
  busy = ref(false),
  ack = ref(false),
  failure = ref(''),
  saved = ref<ImportSaved | null>(null),
  tab = ref('all'),
  previewPage = ref(1);
// Import history is open by default so recent imports are visible without an extra click.
const historyExpanded = ref<string[]>(['history']);
const batches = ref<WorkbookBatch[]>([]),
  batch = ref<number>(),
  rows = ref<SourceRow[]>([]),
  total = ref(0),
  historyBusy = ref(false),
  page = ref(1),
  keyword = ref(''),
  reviewOnly = ref(false);
let applied = '',
  sequence = 0;
const previewRows = computed(() =>
  (preview.value?.rows || []).filter(
    r =>
      tab.value === 'all' ||
      (tab.value === 'review' && r.warnings?.length) ||
      (tab.value === 'errors' && r.errors?.length)
  )
);
const visiblePreviewRows = computed(() =>
  previewRows.value.slice((previewPage.value - 1) * 20, previewPage.value * 20)
);
const canSave = computed(
  () =>
    canUpload.value &&
    file.value &&
    preview.value &&
    preview.value.canImport !== false &&
    !preview.value.errorCount &&
    !preview.value.duplicates?.length &&
    ack.value &&
    !busy.value
);
function choose(e: Event) {
  const input = e.target as HTMLInputElement;
  let selected = input.files?.[0] || null;
  preview.value = null;
  ack.value = false;
  saved.value = null;
  failure.value = '';
  if (selected && (!/\.xlsx$/i.test(selected.name) || !selected.size || selected.size > 10 * 1024 * 1024)) {
    ElMessage.warning('10MB以下の .xlsx を選択してください');
    input.value = '';
    selected = null;
  }
  file.value = selected;
}
async function parse() {
  if (!file.value || busy.value) return;
  busy.value = true;
  failure.value = '';
  ack.value = false;
  saved.value = null;
  try {
    const body = new FormData();
    body.append('file', file.value);
    preview.value = await api(endpoint.value + '/preview', { method: 'POST', body });
    previewPage.value = 1;
    tab.value = 'all';
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
async function save() {
  const current = preview.value;
  if (!canSave.value || !file.value || !current) return;
  busy.value = true;
  failure.value = '';
  try {
    const body = new FormData();
    body.append('file', file.value);
    body.append('previewHash', current.fileHash);
    body.append('validationToken', current.validationToken || '');
    body.append('acknowledgeReview', 'true');
    const result = await api<ImportSaved>(endpoint.value, { method: 'POST', body });
    saved.value = result;
    preview.value = null;
    ack.value = false;
    ElMessage.success('原資料を保存しました');
    await loadBatches();
    batch.value = result.batchId;
    page.value = 1;
    keyword.value = '';
    applied = '';
    reviewOnly.value = false;
    await loadRows();
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
async function loadBatches() {
  try {
    batches.value = await api<WorkbookBatch[]>(endpoint.value + '/batches');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
async function loadRows() {
  const request = ++sequence;
  rows.value = [];
  total.value = 0;
  if (!batch.value) return;
  historyBusy.value = true;
  try {
    const d = await api<Paged<SourceRow>>(
      endpoint.value +
        `/batches/${batch.value}/rows?` +
        query({ page: page.value - 1, size: 20, keyword: applied, reviewOnly: reviewOnly.value })
    );
    if (request === sequence) {
      rows.value = d.rows;
      total.value = d.total;
    }
  } catch (e) {
    if (request === sequence) ElMessage.error(errorMessage(e));
  } finally {
    if (request === sequence) historyBusy.value = false;
  }
}
function search() {
  applied = keyword.value;
  page.value = 1;
  void loadRows();
}
function selectBatch() {
  keyword.value = '';
  applied = '';
  reviewOnly.value = false;
  page.value = 1;
  void loadRows();
}
function openResults(id?: number) {
  void router.push({
    path: '/exports',
    query: { type: props.kind === 'packing' ? 'packing' : 'invoice', source: props.kind, ...(id ? { batch: id } : {}) }
  });
}
async function original() {
  if (!batch.value) return;
  const b = batches.value.find(x => x.batch_id === batch.value);
  try {
    await download(endpoint.value + `/batches/${batch.value}/file`, b?.file_name || 'source.xlsx');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
onMounted(async () => {
  await loadBatches();
  if (batches.value.length) {
    batch.value = batches.value[0].batch_id;
    await loadRows();
  }
});
</script>
<template>
  <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon class="import-result" />
  <section v-if="canUpload" class="panel">
    <header class="panel-heading">{{ title }}（Excel）</header>
    <div class="panel-body">
      <p class="file-format">対象シート：{{ title }}_元データ ｜ 対応形式：Excel（.xlsx） ｜ 上限：10MB・10,000行</p>
      <div class="upload-row">
        <ImportFilePicker
          :label="kind === 'packing' ? 'パッキングリストExcel' : 'インボイスExcel'"
          accept=".xlsx"
          :file-name="file?.name"
          :disabled="busy"
          @change="choose"
        /><el-button type="primary" :disabled="!file" :loading="busy" @click="parse">プレビュー</el-button>
      </div>
      <template v-if="preview"
        ><ImportPreviewSummary :preview="preview" />
        <div class="preview-summary">
          <strong>{{ preview.rowCount }} 行</strong><span>契約番号 {{ preview.contractCount }} 件</span
          ><span>要確認 {{ preview.reviewRows }} 行</span>
        </div>
        <el-tabs v-model="tab" @tab-change="previewPage = 1"
          ><el-tab-pane label="明細" name="all" /><el-tab-pane
            :label="`要確認（${preview.reviewRows ?? 0}）`"
            name="review" /><el-tab-pane :label="`エラー（${preview.errorCount ?? 0}）`" name="errors" /></el-tabs
        ><WorkbookSourceRows :kind="kind" :rows="visiblePreviewRows" /><el-pagination
          :pager-count="5"
          v-model:current-page="previewPage"
          :total="previewRows.length"
          :page-size="20"
          layout="total,prev,pager,next"
        />
        <div class="review-actions">
          <el-checkbox
            v-model="ack"
            :disabled="busy || preview.canImport === false || !!preview.errorCount || !!preview.duplicates?.length"
            >取込内容および要確認事項を確認しました。</el-checkbox
          ><el-button type="primary" :disabled="!canSave" :loading="busy" @click="save">原資料として保存</el-button>
        </div></template
      >
    </div>
  </section>
  <el-alert v-else title="取込権限がありません。管理者にお問い合わせください。" type="info" :closable="false" />
  <el-alert
    v-if="saved"
    :title="`取込みが完了しました。取込管理番号：${saved.batchId} ／ 明細数：${saved.rowCount}行 ／ 契約数：${saved.contractCount}件 ／ 要確認：${saved.reviewRows}行`"
    type="success"
    :closable="false"
    show-icon
    class="import-result"
  />
  <div v-if="saved" class="actions module-import-actions">
    <el-button type="primary" plain @click="openResults(saved.batchId)">取込データの検索結果を確認</el-button>
  </div>
  <el-collapse v-model="historyExpanded" class="import-history"
    ><el-collapse-item title="取込み履歴（最新50件）" name="history"
      ><section v-if="historyExpanded.includes('history')" class="panel">
        <div class="panel-body">
          <el-empty v-if="!batches.length" description="まだ原資料は保存されていません" /><template v-else
            ><div class="history-tools">
              <el-select v-model="batch" aria-label="取込み履歴" class="batch-select" @change="selectBatch"
                ><el-option
                  v-for="b in batches"
                  :key="b.batch_id"
                  :value="b.batch_id"
                  :label="`取込管理番号：${b.batch_id} ｜ ${b.file_name} ｜ ${b.row_count}行・契約${b.contract_count}件`" /></el-select
              ><el-button @click="original">元ファイル</el-button
              ><el-button @click="openResults(batch)">検索結果</el-button>
            </div>
            <div class="import-filters">
              <el-input
                v-model="keyword"
                :aria-label="kind === 'packing' ? '包装資料検索' : 'インボイス資料検索'"
                :placeholder="
                  kind === 'packing' ? '契約番号・設備・型番・分解部名称' : '契約番号・商品・型番・メーカー'
                "
                clearable
                maxlength="200"
                @keyup.enter="search"
              /><el-checkbox
                v-model="reviewOnly"
                @change="
                  page = 1;
                  loadRows();
                "
                >要確認のみ</el-checkbox
              ><el-button type="primary" @click="search">検索</el-button>
            </div>
            <WorkbookSourceRows :kind="kind" :rows="rows" :loading="historyBusy" /><el-pagination
              :pager-count="5"
              v-model:current-page="page"
              :total="total"
              :page-size="20"
              layout="total,prev,pager,next"
              @current-change="loadRows"
          /></template>
        </div></section></el-collapse-item
  ></el-collapse>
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
.module-import-actions {
  margin-bottom: 18px;
}
.upload-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.upload-row .el-button {
  margin-left: 0;
}
.import-result {
  margin-bottom: 18px;
}
.file-format {
  margin-top: 0;
}
.preview-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 16px 0;
  font-size: var(--text-sm);
}
.review-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 18px;
}
.review-actions .el-checkbox {
  height: auto;
  align-items: flex-start;
  white-space: normal;
  max-width: 100%;
  margin-right: 0;
}
.review-actions :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.7;
}
.review-actions :deep(.el-checkbox__input) {
  margin-top: 5px;
}
.history-tools,
.import-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.history-tools .el-button + .el-button {
  margin-left: 0;
}
.batch-select {
  flex: 1;
  min-width: 200px;
  max-width: 46rem;
}
.import-filters {
  margin: 18px 0;
}
.import-filters .el-input {
  flex: 1;
  min-width: 220px;
}
.el-pagination {
  margin-top: 16px;
}
@media (max-width: 640px) {
  .batch-select {
    flex-basis: 100%;
    min-width: 0;
  }
  .import-filters .el-input {
    flex-basis: 100%;
    min-width: 0;
  }
}
</style>
