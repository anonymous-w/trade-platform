<script setup lang="ts">
import DetailPageActions from '../components/DetailPageActions.vue';
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, download, errorMessage, ApiError } from '../api/http';
const route = useRoute(),
  router = useRouter(),
  sales = computed(() => route.path.startsWith('/sales/')),
  id = String(route.params.id);
const docs = ref<any[]>([]),
  picked = ref<number | null>(null),
  loading = ref(true),
  failure = ref(''),
  frame = ref<HTMLIFrameElement | null>(null);
const previewUrl = ref(''),
  previewBusy = ref(false),
  previewFailure = ref('');
const current = computed(() => docs.value.find(d => d.document_id === picked.value));
const documentTypes: Record<string, string> = {
  INVOICE: 'インボイス',
  PACKING_LIST: 'パッキングリスト',
  ORDER: '受注書',
  CONTRACT: '契約書',
  OTHER: 'その他'
};
let previewSequence = 0,
  controller: AbortController | undefined;
function releasePreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = '';
}
async function openPreview() {
  const sequence = ++previewSequence,
    selected = picked.value;
  controller?.abort();
  releasePreview();
  previewFailure.value = '';
  previewBusy.value = false;
  if (!selected) return;
  controller = new AbortController();
  previewBusy.value = true;
  try {
    const blob = await api<Blob>('/documents/' + selected + '/content', { signal: controller.signal });
    if (sequence !== previewSequence) return;
    if (!(blob instanceof Blob) || !blob.size || blob.type !== 'application/pdf')
      throw new Error('PDF形式の原票を取得できませんでした。');
    previewUrl.value = URL.createObjectURL(blob);
  } catch (e) {
    if (sequence === previewSequence && !(e instanceof DOMException && e.name === 'AbortError'))
      previewFailure.value =
        e instanceof ApiError && e.status === 404 ? '原票ファイルが見つかりません。' : errorMessage(e);
  } finally {
    if (sequence === previewSequence) previewBusy.value = false;
  }
}
async function load() {
  loading.value = true;
  failure.value = '';
  try {
    const data = await api<any>((sales.value ? '/sales/' : '/exports/') + id);
    docs.value = data.documents || [];
    const next = docs.value.some(d => d.document_id === picked.value)
      ? picked.value
      : (docs.value[0]?.document_id ?? null);
    if (next === picked.value) void openPreview();
    else picked.value = next;
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
async function save() {
  if (!current.value) return;
  try {
    await download('/documents/' + current.value.document_id + '/download', current.value.file_name);
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
function printDocument() {
  if (!previewUrl.value) return;
  try {
    frame.value?.contentWindow?.focus();
    frame.value?.contentWindow?.print();
  } catch {
    ElMessage.warning('PDFをダウンロードして印刷してください');
  }
}
watch(picked, () => void openPreview());
onMounted(load);
onBeforeUnmount(() => {
  previewSequence++;
  controller?.abort();
  releasePreview();
});
</script>
<template>
  <DetailPageActions
    ><el-button @click="router.push((sales ? '/sales/' : '/exports/') + id)">詳細に戻る</el-button></DetailPageActions
  >
  <div class="toolbar detail-toolbar">
    <div class="actions document-actions">
      <el-select v-model="picked" placeholder="ファイル選択" class="document-select" :disabled="loading || !docs.length"
        ><el-option
          v-for="d in docs"
          :key="d.document_id"
          :label="(documentTypes[d.document_type] || d.document_type) + ' : ' + d.file_name"
          :value="d.document_id" /></el-select
      ><el-button type="primary" :disabled="loading || !picked" @click="save">ダウンロード</el-button
      ><el-button :disabled="!previewUrl || previewBusy" @click="printDocument">印刷</el-button>
    </div>
  </div>
  <div v-loading="loading || previewBusy" class="panel panel-body document-preview">
    <el-result v-if="failure" icon="error" title="書類を読み込めません" :sub-title="failure"
      ><template #extra><el-button @click="load">再試行</el-button></template></el-result
    >
    <el-result v-else-if="previewFailure" icon="error" title="原票を読み込めません" :sub-title="previewFailure"
      ><template #extra><el-button @click="openPreview">再試行</el-button></template></el-result
    >
    <iframe
      v-else-if="previewUrl"
      :key="previewUrl"
      ref="frame"
      class="pdf-frame"
      :src="previewUrl"
      title="PDF原票プレビュー"
    />
    <el-empty v-else-if="!loading && !previewBusy && !picked" description="関連する原票がありません" />
  </div>
</template>
<style scoped>
.document-actions {
  max-width: 100%;
}
.document-select {
  width: 360px;
  max-width: 100%;
}
.document-preview {
  min-height: 160px;
  min-width: 0;
}
.document-preview :deep(.el-result__subtitle) {
  overflow-wrap: anywhere;
}
@media (max-width: 640px) {
  .document-select {
    width: 100%;
  }
}
</style>
