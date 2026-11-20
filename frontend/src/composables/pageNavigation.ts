import {
  computed,
  inject,
  onActivated,
  onMounted,
  provide,
  reactive,
  ref,
  watch,
  type InjectionKey,
  type Ref
} from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';

export const modules: Record<string, string> = {
  '/exports': '輸出管理一覧',
  '/exports/records': '登録済み輸出（従来検索）',
  '/sales': '販売管理',
  '/containers': 'コンテナ実績',
  '/registration': 'データ登録',
  '/import': 'データ取込み',
  '/monitor': '5年間監視記載',
  '/admin/users': 'ユーザー管理',
  '/admin/deleted': '削除済みデータ'
};

function createNavigation(route: RouteLocationNormalizedLoaded) {
  const lists = reactive<Record<string, string>>({});
  const origins = reactive<Record<string, string>>({});
  const detailPath = computed(() => route.path.replace(/\/documents$/, ''));
  // Explicit, internal recycle-list destination survives detail refresh and direct links.
  const deletedReturn = computed(() => {
    if (!/^\/(?:exports\/results\/(?:source|invoice-source|registration)|monitor)\/\d+$/.test(route.path)) return null;
    const target = route.query.returnTo;
    return typeof target === 'string' &&
      target.length <= 2000 &&
      !/[\u0000-\u001f\u007f]/.test(target) &&
      /^\/(?:admin|exports)\/deleted(?:\?[^#]*)?$/.test(target)
      ? target
      : null;
  });
  const modulePath = computed(() =>
    deletedReturn.value
      ? deletedReturn.value.startsWith('/admin/deleted')
        ? '/admin/deleted'
        : new URLSearchParams(deletedReturn.value.split('?')[1] || '').get('scope') === 'monitor'
          ? '/monitor'
          : '/exports'
      : route.path === '/exports/deleted' && ['exports', 'monitor'].includes(String(route.query.scope))
        ? route.query.scope === 'monitor'
          ? '/monitor'
          : '/exports'
        : /^\/(?:registrations|exports\/results\/invoice-source|monitor)\/\d+(?:\/edit)?$/.test(route.path) &&
            route.query.from === 'registration'
          ? '/registration'
          : origins[detailPath.value] || String(route.meta.modulePath || '/exports')
  );
  watch(
    () => route.fullPath,
    (fullPath, previous) => {
      if (route.meta.listPage) lists[route.path] = fullPath;
      else if (previous) {
        const previousPath = previous.split('?')[0].split('#')[0];
        if (modules[previousPath] && previousPath !== '/registration') origins[detailPath.value] = previousPath;
      }
    },
    { immediate: true, flush: 'sync' }
  );
  return {
    modulePath,
    moduleTitle: computed(() => (deletedReturn.value ? '削除済みデータ' : modules[modulePath.value])),
    returningToDeleted: computed(() => !!deletedReturn.value),
    listTarget: () => deletedReturn.value || lists[modulePath.value] || modulePath.value
  };
}

const navigationKey: InjectionKey<ReturnType<typeof createNavigation>> = Symbol('page-navigation');
const revisionKey: InjectionKey<Ref<number>> = Symbol('list-data-revision');

export function providePageNavigation(route: RouteLocationNormalizedLoaded) {
  const navigation = createNavigation(route);
  const revision = ref(0);
  provide(navigationKey, navigation);
  provide(revisionKey, revision);
  return {
    ...navigation,
    invalidateLists: () => {
      revision.value++;
    }
  };
}

export function usePageNavigation() {
  const navigation = inject(navigationKey);
  if (!navigation) throw new Error('Page navigation requires LayoutView');
  return navigation;
}

// Keep applied queries and results on detail returns; refresh those same queries after an import.
export function useCachedQuery(load: () => unknown) {
  const revision = inject(revisionKey, ref(0));
  let loadedRevision = revision.value;
  onMounted(() => {
    loadedRevision = revision.value;
    void load();
  });
  onActivated(() => {
    if (loadedRevision !== revision.value) {
      loadedRevision = revision.value;
      void load();
    }
  });
}
