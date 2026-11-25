import { createRouter, createWebHistory } from 'vue-router';
import { currentUser, user, ApiError } from '../api/http';
import { installNavigationProgress } from '../composables/navigationProgress';
import { installStaleChunkReload } from './staleChunks';
import LoginView from '../views/LoginView.vue';
import LayoutView from '../views/LayoutView.vue';
const ExportList = () => import('../views/ExportList.vue');
const DeadlineDetail = () => import('../views/DeadlineDetail.vue');
const ImportView = () => import('../views/ImportView.vue');
const MonitorView = () => import('../views/MonitorView.vue');
const HomeView = () => import('../views/HomeView.vue');
const RegistrationForm = () => import('../views/RegistrationForm.vue');
const RegistrationDetail = () => import('../views/RegistrationDetail.vue');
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
        path: 'password',
        meta: { modulePath: '/home', pageTitle: 'パスワード変更' },
        component: () => import('../views/PasswordChange.vue')
      },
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
        component: DeadlineDetail
      }
    ]
  },
  { path: '/:pathMatch(.*)*', redirect: '/home' }
];
const router = createRouter({ history: createWebHistory(), routes });
installNavigationProgress(router);
installStaleChunkReload(router);
router.beforeEach(async (to, from) => {
  if (to.meta.public) return true;
  // Query-only changes on the same page (type tabs, paging, search conditions) keep the session that was
  // already verified; an expired session is still caught by the page's next API request (401).
  if (user.value && from.matched.length && to.path === from.path) return true;
  try {
    await currentUser();
    // A password set by an administrator is replaced before anything else.
    if (user.value?.mustChangePassword && to.path !== '/password') return { path: '/password' };
    return true;
  } catch (e) {
    return {
      path: '/login',
      query: { redirect: to.fullPath, ...(e instanceof ApiError && e.status === 401 ? {} : { unavailable: '1' }) }
    };
  }
});
window.addEventListener('password-change-required', () => {
  if (router.currentRoute.value.path !== '/password') void router.replace('/password');
});
window.addEventListener('session-expired', () => {
  if (router.currentRoute.value.path !== '/login')
    void router.replace({ path: '/login', query: { redirect: router.currentRoute.value.fullPath, expired: '1' } });
});
export default router;
