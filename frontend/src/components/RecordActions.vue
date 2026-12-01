<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, errorMessage, user } from '../api/http';
import type { RecordMeta } from '../api/types';
const props = defineProps<{
    kind: string;
    id: string | number;
    version?: string | number | null;
    deleted?: boolean;
    disabled?: boolean;
    canEdit?: boolean;
  }>(),
  emit = defineEmits<{ changed: [] }>(),
  router = useRouter(),
  route = useRoute(),
  busy = ref(false);
const canEdit = computed(() => allowed.value || !!props.canEdit);
const allowed = computed(
  () =>
    user.value?.roles.includes('ROLE_ADMIN') &&
    ['source', 'invoice-source', 'registration', 'deadline'].includes(props.kind)
);
function edit() {
  void router.push({
    path:
      props.kind === 'registration'
        ? `/registrations/${props.id}/edit`
        : props.kind === 'deadline'
          ? `/monitor/${props.id}/edit`
          : `/exports/results/${props.kind}/${props.id}/edit`,
    query:
      route.query.from === 'registration'
        ? { from: 'registration', ...(route.query.type ? { type: String(route.query.type) } : {}) }
        : {}
  });
}
async function act(restore = false) {
  if (busy.value || props.disabled || !allowed.value) return;
  busy.value = true;
  try {
    const meta = await api<RecordMeta>(`/business-records/${props.kind}/${props.id}`);
    if (props.version != null && Number(props.version) !== meta.version)
      throw new Error('他の操作で変更されています。詳細を再読込みしてください。');
    const name = meta.fields.equipmentName || meta.fields.goods || meta.fields.productName;
    const fact = (label: string, value: string) => h('div', [h('dt', label), h('dd', value)]);
    const replaced = restore && meta.replacedByImport ? meta.replacedByImport : null;
    const content = h('div', { class: 'record-confirm-content' }, [
      h(
        'p',
        { class: 'record-confirm-question' },
        restore ? 'このデータを復元しますか？' : 'このデータを削除しますか？'
      ),
      h('dl', { class: 'record-confirm-facts' }, [
        fact('契約番号', meta.fields.contractNo || '—'),
        ...(name ? [fact('設備・商品', name)] : [])
      ]),
      ...(replaced
        ? [
            h(
              'p',
              { class: 'record-confirm-warning' },
              `この手入力の記録は取込み（取込管理番号 ${replaced}）で置き換えられています。復元すると、取込んだ明細と重複して数量・金額が計上されます。取込んだ明細に含まれていない場合だけ復元してください。`
            )
          ]
        : [])
    ]);
    await ElMessageBox.confirm(content, restore ? '復元の確認' : '削除の確認', {
      customClass: 'record-confirm-dialog',
      confirmButtonText: restore ? '復元' : '削除',
      cancelButtonText: 'キャンセル',
      type: 'warning',
      confirmButtonClass: restore ? '' : 'el-button--danger'
    });
    await api(`/business-records/${props.kind}/${props.id}` + (restore ? '/restore' : ''), {
      method: restore ? 'POST' : 'DELETE',
      body: JSON.stringify(replaced ? { version: meta.version, restoreReplaced: true } : { version: meta.version })
    });
    ElMessage.success(restore ? '復元しました' : '削除しました');
    emit('changed');
    if (!restore)
      await router.push({
        path: '/exports/deleted',
        query: { scope: props.kind === 'deadline' ? 'monitor' : 'exports' }
      });
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(errorMessage(e));
  } finally {
    busy.value = false;
  }
}
onBeforeUnmount(() => {
  if (busy.value) ElMessageBox.close();
});
</script>
<template>
  <div v-if="allowed || canEdit" class="record-actions">
    <el-button v-if="!deleted && canEdit" type="primary" :disabled="busy || props.disabled" @click="edit"
      >編集</el-button
    ><el-button
      v-if="allowed && !deleted"
      type="danger"
      plain
      :disabled="props.disabled"
      :loading="busy"
      @click="act(false)"
      >削除</el-button
    ><el-button
      v-else-if="allowed && deleted"
      type="primary"
      plain
      :disabled="props.disabled"
      :loading="busy"
      @click="act(true)"
      >復元</el-button
    >
  </div>
</template>
<style scoped>
.record-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.record-actions .el-button + .el-button {
  margin-left: 0;
}
</style>
