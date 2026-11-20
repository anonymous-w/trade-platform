import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, type RouteLocationNormalized } from 'vue-router';
import { ElMessageBox } from 'element-plus';

export function useUnsavedChanges(dirty: Ref<boolean>, enabled: Ref<boolean>) {
  let confirmation: Promise<boolean> | null = null;
  async function leave(to: RouteLocationNormalized) {
    if (to.meta.public || !enabled.value || !dirty.value) return true;
    if (!confirmation)
      confirmation = ElMessageBox.confirm('入力中の内容は保存されていません。移動しますか？', '未保存の変更', {
        confirmButtonText: '移動する',
        cancelButtonText: '入力を続ける',
        type: 'warning',
        closeOnClickModal: false
      })
        .then(
          () => true,
          () => false
        )
        .finally(() => {
          confirmation = null;
        });
    return confirmation;
  }
  function unload(event: BeforeUnloadEvent) {
    if (dirty.value && enabled.value) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  onBeforeRouteLeave(leave);
  onBeforeRouteUpdate(leave);
  watch(enabled, value => {
    if (!value && confirmation) ElMessageBox.close();
  });
  onMounted(() => window.addEventListener('beforeunload', unload));
  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', unload);
    if (confirmation) ElMessageBox.close();
  });
}
