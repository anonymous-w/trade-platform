export const businessModules = [
  { path: '/exports', number: '01', title: '輸出管理一覧', description: '輸出案件の検索・照会・詳細確認' },
  { path: '/import', number: '02', title: 'データ取込み', description: '外部ファイルのアップロード・取込み' },
  { path: '/registration', number: '03', title: 'データ登録', description: '輸出案件の新規登録・更新' },
  { path: '/monitor', number: '04', title: '5年間監視記載', description: '監視対象データの登録・確認' }
];

const pageLoaders: Record<string, () => Promise<unknown>> = {
  '/exports': () => import('./views/ExportList.vue'),
  '/import': () => import('./views/ImportView.vue'),
  '/registration': () => import('./views/RegistrationView.vue'),
  '/monitor': () => import('./views/MonitorView.vue')
};
const preloaded = new Set<string>();
export function preloadBusinessPage(path: string) {
  if (preloaded.has(path) || !pageLoaders[path]) return;
  // Respect constrained connections; navigation still loads the normal route when clicked.
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  if (connection?.saveData || connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g') return;
  preloaded.add(path);
  void pageLoaders[path]().catch(() => {
    preloaded.delete(path);
  });
}
