import { createRouter, createWebHistory } from 'vue-router';
import { currentUser, ApiError } from '../api/http';
import { installNavigationProgress } from '../composables/navigationProgress';
import LoginView from '../views/LoginView.vue';
import LayoutView from '../views/LayoutView.vue';
const ExportList = () => import('../views/ExportList.vue');
const ExportDetail = () => import('../views/ExportDetail.vue');
const DocumentPreview = () => import('../views/DocumentPreview.vue');
const ContainerHistory = () => import('../views/ContainerHistory.vue');
const SalesList = () => import('../views/SalesList.vue');
const DeadlineDetail = () => import('../views/DeadlineDetail.vue');
const SalesDetail = () => import('../views/SalesDetail.vue');
const ImportView = () => import('../views/ImportView.vue');
const MonitorView = () => import('../views/MonitorView.vue');
const HomeView = () => import('../views/HomeView.vue');
const RegistrationForm = () => import('../views/RegistrationForm.vue');
const RegistrationDetail = () => import('../views/RegistrationDetail.vue');
const ExportSourceDetail = () => import('../views/ExportSourceDetail.vue');
const LegacyExportList = () => import('../views/LegacyExportList.vue');
const BusinessRecordDetail = () => import('../views/BusinessRecordDetail.vue');
const routes = [
  { path: '/login', component: LoginView, meta: { public: true } },
  {
    path: '/',
    component: LayoutView,
    children: [
      { path: '', redirect: '/home' },
      { path: 'home', meta: { modulePath: '/home', listPage: true }, component: HomeView },
      {
        path: 'admin/users',
        meta: { modulePath: '/admin/users', listPage: true },
        component: () => import('../views/UserManagement.vue')
      },
      {
        path: 'admin/deleted',
        meta: { modulePath: '/admin/deleted', listPage: true },
        component: () => import('../views/DeletedRecords.vue')
      },
      {
        path: 'exports/deleted',
        meta: { modulePath: '/exports', pageTitle: '削除済みデータ' },
        component: () => import('../views/DeletedRecords.vue')
      },
      {
        path: 'exports/results/:kind/:id/edit',
        meta: { modulePath: '/exports', pageTitle: '取込データ編集' },
        component: () => import('../views/SourceEditForm.vue')
      },
      { path: 'exports', meta: { modulePath: '/exports', listPage: true }, component: ExportList },
      {
        path: 'exports/results/:kind/:id',
        meta: { modulePath: '/exports', pageTitle: '輸出データ詳細' },
        component: BusinessRecordDetail
      },
      {
        path: 'exports/records',
        meta: { modulePath: '/exports/records', listPage: true },
        component: LegacyExportList
      },
      {
        path: 'exports/sources/:id',
        meta: { modulePath: '/exports', pageTitle: '原資料詳細' },
        component: ExportSourceDetail
      },
      {
        path: 'registration',
        meta: { modulePath: '/registration', listPage: true },
        component: () => import('../views/RegistrationView.vue')
      },
      {
        path: 'registrations/:id',
        meta: { modulePath: '/exports', pageTitle: '登録データ詳細' },
        component: RegistrationDetail
      },
      {
        path: 'registrations/:id/edit',
        meta: { modulePath: '/exports', pageTitle: '登録データ編集', parentTitle: '登録データ詳細' },
        component: RegistrationForm
      },
      { path: 'exports/:id', meta: { modulePath: '/exports', pageTitle: '輸出詳細' }, component: ExportDetail },
      {
        path: 'exports/:id/documents',
        meta: { modulePath: '/exports', pageTitle: '原票プレビュー', parentTitle: '輸出詳細' },
        component: DocumentPreview
      },
      { path: 'containers', meta: { modulePath: '/containers', listPage: true }, component: ContainerHistory },
      { path: 'sales', meta: { modulePath: '/sales', listPage: true }, component: SalesList },
      {
        path: 'sales/contracts/:id',
        meta: { modulePath: '/sales', pageTitle: '受注詳細（契約情報）' },
        component: DeadlineDetail,
        props: { mode: 'sales' }
      },
      { path: 'sales/:id', meta: { modulePath: '/sales', pageTitle: '受注詳細' }, component: SalesDetail },
      {
        path: 'sales/:id/documents',
        meta: { modulePath: '/sales', pageTitle: '帳票プレビュー', parentTitle: '受注詳細' },
        component: DocumentPreview
      },
      { path: 'import', meta: { modulePath: '/import', listPage: true }, component: ImportView },
      { path: 'monitor', meta: { modulePath: '/monitor', listPage: true }, component: MonitorView },
      {
        path: 'monitor/:id/edit',
        meta: { modulePath: '/monitor', pageTitle: '監視データ編集' },
        component: () => import('../views/SourceEditForm.vue')
      },
      {
        path: 'monitor/:id',
        meta: { modulePath: '/monitor', pageTitle: '監視詳細' },
        component: DeadlineDetail,
        props: { mode: 'monitor' }
      }
    ]
  },
  { path: '/:pathMatch(.*)*', redirect: '/home' }
];
const router = createRouter({ history: createWebHistory(), routes });
installNavigationProgress(router);
router.beforeEach(async to => {
  if (to.meta.public) return true;
  try {
    await currentUser();
    return true;
  } catch (e) {
    return {
      path: '/login',
      query: { redirect: to.fullPath, ...(e instanceof ApiError && e.status === 401 ? {} : { unavailable: '1' }) }
    };
  }
});
window.addEventListener('session-expired', () => {
  if (router.currentRoute.value.path !== '/login')
    void router.replace({ path: '/login', query: { redirect: router.currentRoute.value.fullPath, expired: '1' } });
});
export default router;
