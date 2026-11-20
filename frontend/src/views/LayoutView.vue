<script setup lang="ts">
import NotificationCenter from '../components/NotificationCenter.vue';
import PageNavigation from '../components/PageNavigation.vue';
import BusinessIcon from '../components/BusinessIcon.vue';
import { businessModules, preloadBusinessPage } from '../businessModules';
import { adminModules } from '../adminModules';
import { providePageNavigation } from '../composables/pageNavigation';
import { navigationPending } from '../composables/navigationProgress';
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { user, logout, errorMessage } from '../api/http';
const router = useRouter(),
  route = useRoute(),
  signingOut = ref(false);
const name = computed(() => user.value?.username || ''),
  role = computed(() => (user.value?.roles.includes('ROLE_ADMIN') ? '管理者' : '一般ユーザー'));
const main = ref<{ $el: HTMLElement } | null>(null);
const surface = ref<HTMLElement | null>(null);
let entrance: Animation | undefined;
const { modulePath, invalidateLists } = providePageNavigation(route);
const cachedViews = ['ExportList', 'LegacyExportList', 'SalesList', 'ContainerHistory', 'MonitorView'];
const scrollPositions = new Map<string, number>();
watch(
  () => route.path,
  async (path, previous) => {
    if (previous) scrollPositions.set(previous, main.value?.$el.scrollTop || 0);
    await nextTick();
    if (route.path === path) {
      main.value?.$el.scrollTo({ top: scrollPositions.get(path) || 0, left: 0 });
      entrance?.cancel();
      if (!window.matchMedia('(prefers-reduced-motion:reduce)').matches)
        entrance = surface.value?.animate(
          [
            { opacity: 0.5, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          { duration: 160, easing: 'cubic-bezier(.2,.7,.3,1)' }
        );
    }
  }
);
onMounted(() => window.addEventListener('business-operation-complete', invalidateLists));
onBeforeUnmount(() => {
  window.removeEventListener('business-operation-complete', invalidateLists);
  entrance?.cancel();
});
async function signout() {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    await logout();
    await router.replace('/login');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  } finally {
    signingOut.value = false;
  }
}
</script>
<template>
  <el-container class="shell">
    <el-aside width="226px" class="sidebar">
      <div class="brand system-home">
        <router-link to="/home" class="brand-logo snk-home-link" aria-label="SNK ホーム" title="ホームへ"
          ><img src="../assets/snk-logo.png" alt="SNK" width="160" height="80" draggable="false" /></router-link
        ><router-link to="/home" class="brand-caption" aria-label="輸出管理システム ホーム"
          >EXPORT<br />MANAGEMENT</router-link
        >
      </div>
      <div class="sidebar-label">業務メニュー</div>
      <el-menu :default-active="modulePath === '/exports/records' ? '/exports' : modulePath" router class="main-menu">
        <el-menu-item
          v-for="m in businessModules"
          :key="m.path"
          :index="m.path"
          @pointerenter="preloadBusinessPage(m.path)"
          @focus="preloadBusinessPage(m.path)"
          ><BusinessIcon class="menu-icon" :kind="m.number" /><span>{{ m.title }}</span></el-menu-item
        >
      </el-menu>
      <div v-if="user?.roles.includes('ROLE_ADMIN')" class="admin-navigation">
        <div class="sidebar-label">システム管理</div>
        <el-menu :default-active="modulePath" router class="admin-menu"
          ><el-menu-item v-for="item in adminModules" :key="item.path" :index="item.path"
            ><BusinessIcon class="menu-icon" :kind="item.kind" /><span>{{ item.title }}</span></el-menu-item
          ></el-menu
        >
      </div>
    </el-aside>
    <el-container class="workspace">
      <el-header class="topbar">
        <router-link to="/home" class="system-name"
          >輸出管理システム<small>EXPORT MANAGEMENT SYSTEM</small></router-link
        >
        <div class="user-actions">
          <NotificationCenter />
          <div class="user-profile" :title="name + '（' + role + '）'">
            <span class="user-avatar" aria-hidden="true">{{ name.slice(0, 1).toUpperCase() }}</span><span
              class="user-label"
              ><span class="user-name" :title="name">{{ name }}</span
              ><small>{{ role }}</small></span
            >
          </div>
          <el-button class="logout-button" :loading="signingOut" @click="signout">ログアウト</el-button>
        </div>
      </el-header>
      <el-main
        ref="main"
        class="content"
        :class="{ 'home-content': route.path === '/home' }"
        :aria-busy="navigationPending"
      >
        <PageNavigation v-if="route.path !== '/home'" />
        <div ref="surface" class="page-surface">
          <router-view v-slot="{ Component }">
            <keep-alive :include="cachedViews" :max="5">
              <component :is="Component" :key="route.path" />
            </keep-alive>
          </router-view>
        </div>
      </el-main>
    </el-container>
  </el-container>
</template>
<style scoped>
.snk-home-link {
  cursor: pointer;
  text-decoration: none;
}
.snk-home-link img {
  cursor: pointer;
  user-select: none;
  -webkit-user-drag: none;
}
.brand-caption {
  text-decoration: none;
}
.snk-home-link:focus-visible,
.brand-caption:focus-visible {
  outline: 2px solid #b3c8e8;
  outline-offset: 4px;
}
</style>
<style scoped>
.admin-menu {
  border: 0;
  background: transparent;
  padding: 0 0.75rem 1rem;
}
.admin-menu :deep(.el-menu-item) {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 5px 0;
  min-height: 3.125rem;
  height: auto;
  line-height: 1.6;
  padding: 0.75rem 0.9375rem !important;
  border-radius: 9px;
  color: var(--app-brand-text);
  font-size: var(--text-sm);
}
.admin-menu :deep(.el-menu-item > span) {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}
.admin-menu :deep(.el-menu-item:hover) {
  background: #2b3a50;
  color: #fff;
}
.admin-menu :deep(.el-menu-item.is-active) {
  background: #2d4568;
  color: #fff;
  box-shadow: inset 3px 0 #86a7dc;
  font-weight: 600;
}
.admin-navigation {
  border-top: 1px solid #344258;
  margin: 12px 0 0;
  padding-top: 4px;
}
@media (min-width: 641px) {
  .sidebar {
    overflow-y: auto;
  }
  .main-menu {
    flex: 0 0 auto;
  }
}
@media (max-width: 900px) and (min-width: 641px) {
  .admin-menu {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }
  .admin-menu :deep(.el-menu-item) {
    padding-left: 0.625rem !important;
    padding-right: 0.625rem !important;
    gap: 0.5rem;
  }
}
@media (max-width: 640px) {
  .admin-navigation {
    display: none;
  }
}
</style>
<style scoped>
.sidebar {
  width: 232px !important;
  background: var(--app-brand-deep);
  border-right: 1px solid #304e65;
}
.system-home {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1.8125rem 1.5rem 1.6875rem;
  text-decoration: none;
}
.brand-logo {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 4rem;
  height: 2.4375rem;
  background: var(--app-surface);
  border-radius: 0.4375rem;
}
.brand-logo img {
  display: block;
  width: 3.25rem;
  height: auto;
}
.brand-caption {
  min-width: 0;
  font-size: 0.625rem;
  font-weight: 600;
  line-height: 1.7;
  letter-spacing: 0.08em;
  color: var(--app-brand-text);
  overflow-wrap: anywhere;
}
.sidebar-label {
  padding: 1.1875rem 1.625rem 0.625rem;
  color: #b2c7d8;
  font-size: var(--text-xs);
  letter-spacing: 0.1em;
}
.main-menu {
  padding: 0 0.625rem;
}
.main-menu :deep(.el-menu-item) {
  height: auto;
  min-height: 3.25rem;
  line-height: 1.6;
  margin: 5px 0;
  padding: 0.75rem 0.9375rem !important;
  border-radius: 0.5rem;
  color: var(--app-brand-text);
  font-size: var(--text-sm);
  font-weight: 500;
  gap: 0.75rem;
  transition:
    background 0.18s,
    color 0.18s;
}
.main-menu :deep(.el-menu-item > span) {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}
.main-menu :deep(.el-menu-item:hover) {
  background: #284d69;
  color: #fff;
}
.main-menu :deep(.el-menu-item.is-active) {
  background: #315b7a;
  color: #fff;
  box-shadow: inset 3px 0 #b0cadc;
}
.menu-icon {
  width: 1.1875rem;
  height: 1.1875rem;
  flex-shrink: 0;
}
.sidebar-footer {
  padding: 1.25rem 1.625rem 1.5625rem;
  display: flex;
  flex-direction: column;
  min-width: 0;
  color: #bfd0de;
}
.sidebar-footer-rule {
  height: 1px;
  background: #36556d;
  margin-bottom: 1.125rem;
}
.sidebar-footer > span:not(.sidebar-footer-rule) {
  font-size: var(--text-sm);
  letter-spacing: 0.1em;
}
.sidebar-footer small {
  font-size: var(--text-xs);
  letter-spacing: 0.025em;
  line-height: 1.8;
  margin-top: 5px;
  overflow-wrap: anywhere;
}
.topbar {
  min-height: 4.75rem;
  height: auto;
  flex-wrap: wrap;
  padding: 0.875rem 2rem;
  background: var(--app-brand);
  border-bottom: 1px solid #3d5c74;
}
.system-name {
  min-width: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: 0.015em;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.system-name small {
  display: block;
  font-size: var(--text-xs);
  font-weight: 400;
  letter-spacing: 0.05em;
  color: var(--app-brand-text);
  margin-top: 3px;
}
.user-actions {
  min-width: 0;
  max-width: 100%;
  flex-wrap: wrap;
  gap: 1.25rem;
  margin-left: auto;
}
.user-profile {
  display: flex;
  align-items: center;
  min-width: 0;
  flex-shrink: 0;
  max-width: 100%;
  gap: 0.625rem;
  padding-left: 1.25rem;
  border-left: 1px solid #567188;
}
.user-avatar {
  height: 2.125rem;
  width: 2.125rem;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border-radius: 50%;
  background: #3b607c;
  color: #fff;
  font-size: var(--text-sm);
  font-weight: 600;
}
.user-label {
  min-width: 0;
}
.user-name {
  max-width: 10rem;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.6;
}
.user-label small {
  text-align: left;
  font-size: var(--text-xs);
  margin-top: 2px;
  color: var(--app-brand-text);
}
.logout-button {
  height: auto;
  min-height: 2.25rem;
  padding: 0.4375rem 0.8125rem;
  background: transparent;
  border-color: #8ca7bb;
  border-radius: 0.375rem;
  color: #fff;
  font-size: var(--text-sm);
  line-height: 1.5;
}
.logout-button:hover {
  border-color: #c5d8e5;
  background: #315b78;
  color: #fff;
}
.user-actions :deep(.notification-bell) {
  background: transparent;
  border-color: transparent;
  color: var(--app-brand-text);
  width: 2.25rem;
  height: 2.25rem;
  padding: 0.3125rem;
}
.user-actions :deep(.notification-bell:hover) {
  background: #315b78;
}
.content {
  padding: 1.75rem 2rem;
  background: var(--app-background);
}
.home-content {
  padding: 2rem 2.375rem 1.5rem;
  background: var(--app-background);
}
@media (max-width: 1150px) {
  .sidebar {
    width: 205px !important;
  }
  .system-home {
    padding: 1.6875rem 1.125rem;
  }
  .main-menu :deep(.el-menu-item) {
    padding: 0.75rem 0.6875rem !important;
    gap: 0.625rem;
  }
  .sidebar-label {
    padding-left: 1.4375rem;
  }
  .topbar {
    padding: 0.8125rem 1.5625rem;
  }
  .user-actions {
    gap: 0.875rem;
  }
  .user-profile {
    padding-left: 0.875rem;
  }
  .home-content {
    padding: 1.625rem;
  }
  .content {
    padding: 1.5rem;
  }
}
@media (max-width: 900px) and (min-width: 641px) {
  .sidebar {
    width: 178px !important;
  }
  .system-home {
    gap: 0.5rem;
    padding-left: 1rem;
  }
  .brand-logo {
    width: 3.4375rem;
  }
  .brand-logo img {
    width: 2.75rem;
  }
  .main-menu {
    padding: 0 0.5rem;
  }
  .main-menu :deep(.el-menu-item) {
    padding: 0.75rem 0.625rem !important;
    gap: 0.5rem;
  }
  .menu-icon {
    width: 1.0625rem;
    height: 1.0625rem;
  }
  .sidebar-footer {
    padding-left: 1.25rem;
    padding-right: 1.25rem;
  }
  .topbar {
    gap: 0.75rem;
    padding-right: 1.25rem;
    padding-left: 1.25rem;
  }
  .user-actions {
    gap: 0.625rem;
  }
  .user-profile {
    padding-left: 0.625rem;
    gap: 0.4375rem;
  }
  .user-avatar {
    display: none;
  }
  .home-content {
    padding: 1.4375rem;
  }
  .content {
    padding: 1.25rem;
  }
}
@media (max-width: 640px) {
  .shell {
    --mobile-nav-height: 5rem;
  }
  .sidebar {
    position: fixed;
    z-index: 30;
    inset: auto 0 0;
    width: 100% !important;
    min-height: var(--mobile-nav-height);
    padding-bottom: env(safe-area-inset-bottom);
    border-top: 1px solid var(--app-border);
    border-right: 0;
    background: var(--app-surface);
    box-shadow: 0 -4px 20px #193b5106;
  }
  .system-home,
  .sidebar-label,
  .sidebar-footer {
    display: none;
  }
  .main-menu {
    display: flex;
    flex: 1;
    width: 100%;
    padding: 0 0.3125rem;
    overflow: visible;
  }
  .main-menu :deep(.el-menu-item) {
    flex: 1;
    min-width: 0;
    min-height: var(--mobile-nav-height);
    height: auto;
    margin: 0;
    padding: 0.625rem 0.125rem !important;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.375rem;
    color: var(--app-secondary);
    font-size: clamp(0.6875rem, 0.625rem + 0.33vw, 0.75rem);
    line-height: 1.4;
    border-radius: 0;
    white-space: normal;
    text-align: center;
  }
  .main-menu :deep(.el-menu-item > span) {
    max-width: 100%;
    line-height: 1.4;
  }
  .main-menu :deep(.el-menu-item:hover) {
    background: var(--app-tint);
    color: var(--app-primary);
  }
  .main-menu :deep(.el-menu-item.is-active) {
    background: var(--app-tint);
    color: var(--app-primary-hover);
    box-shadow: inset 0 2px var(--app-primary);
  }
  .menu-icon {
    width: 1.3125rem;
    height: 1.3125rem;
  }
  .topbar {
    padding: 0.9375rem 1.25rem 0.8125rem;
    gap: 0.9375rem;
    min-height: 6.5625rem;
    flex-wrap: wrap;
  }
  .system-name {
    width: 100%;
  }
  .user-actions {
    width: 100%;
    justify-content: flex-end;
    gap: 0.9375rem;
    margin-left: 0;
  }
  .user-profile {
    padding-left: 0.9375rem;
    gap: 0.5rem;
    flex-shrink: 0;
  }
  .user-avatar {
    width: 1.875rem;
    height: 1.875rem;
    font-size: var(--text-xs);
  }
  .user-name {
    max-width: min(7.5rem, 25vw);
  }
  .logout-button {
    min-height: 2.25rem;
  }
  .user-actions :deep(.notification-bell) {
    height: 2.25rem;
  }
  .content,
  .home-content {
    padding: 1.375rem 1.125rem calc(var(--mobile-nav-height) + 1.5rem + env(safe-area-inset-bottom));
  }
}
@media (max-width: 380px) {
  .system-name small {
    display: none;
  }
  .topbar {
    padding-left: 1rem;
    padding-right: 1rem;
  }
  .content,
  .home-content {
    padding-left: 0.875rem;
    padding-right: 0.875rem;
  }
  .user-actions {
    gap: 0.75rem;
  }
  .user-profile {
    padding-left: 0.75rem;
  }
  .user-avatar {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .main-menu :deep(.el-menu-item) {
    transition: none;
  }
}
@media print {
  .sidebar,
  .topbar {
    display: none !important;
  }
  .content,
  .home-content {
    padding: 0;
    background: #fff;
  }
}
</style>
<style scoped>
.sidebar {
  width: 224px !important;
  background: var(--app-brand);
  border-color: #344258;
}
.system-home {
  padding: 1.6rem 1.375rem 1.75rem;
  gap: 0.625rem;
}
.brand-logo {
  width: 4.25rem;
  height: 2.5rem;
  background: #fff;
  border-radius: 6px;
}
.brand-logo img {
  width: 3.625rem;
}
.brand-caption {
  color: var(--app-brand-text);
  font-size: 0.625rem;
  letter-spacing: 0.06em;
}
.sidebar-label {
  padding: 1rem 1.5rem 0.75rem;
  color: #9dacc0;
  font-size: 0.75rem;
  letter-spacing: 0.04em;
}
.main-menu {
  padding: 0 0.75rem;
}
.main-menu :deep(.el-menu-item) {
  min-height: 3.125rem;
  color: #cbd5e3;
  border-radius: 9px;
  gap: 0.75rem;
  margin: 5px 0;
}
.main-menu :deep(.el-menu-item:hover) {
  background: #2b3a50;
  color: #fff;
}
.main-menu :deep(.el-menu-item.is-active) {
  color: #fff;
  background: #2d4568;
  box-shadow: inset 3px 0 #86a7dc;
  font-weight: 600;
}
.topbar {
  min-height: 4.5rem;
  padding: 0.75rem 2rem;
  border-bottom-color: #344258;
  box-shadow: none;
}
.system-name {
  font-size: 1.0625rem;
  letter-spacing: 0.025em;
}
.system-name small {
  font-size: 0.6875rem;
  letter-spacing: 0.075em;
}
.user-profile {
  border-left-color: #46546a;
}
.user-avatar {
  background: #3d4e67;
}
.logout-button {
  border-color: #61728b;
  border-radius: 8px;
}
.logout-button:hover {
  background: #34465f;
  border-color: #a1b2cc;
}
.user-actions :deep(.notification-bell:hover) {
  background: #34465f;
}
.content {
  padding: 1.75rem 2rem;
}
.home-content {
  padding: 2rem 2.25rem;
}
.page-surface {
  min-width: 0;
  position: relative;
}
@media (min-width: 1700px) {
  .content {
    padding: 2rem 2.5rem;
  }
  .home-content {
    padding: 2.5rem 3rem;
  }
}
@media (max-width: 1150px) and (min-width: 901px) {
  .sidebar {
    width: 194px !important;
  }
  .system-home {
    padding-left: 1.125rem;
  }
  .brand-logo {
    width: 3.75rem;
  }
  .brand-logo img {
    width: 3.5rem;
  }
  .main-menu {
    padding: 0 0.5rem;
  }
  .content,
  .home-content {
    padding: 1.5rem;
  }
}
@media (max-width: 900px) and (min-width: 641px) {
  .sidebar {
    width: 178px !important;
  }
  .system-home {
    padding-left: 1rem;
    gap: 0.5rem;
  }
  .brand-logo {
    width: 3.125rem;
  }
  .brand-logo img {
    width: 3rem;
  }
  .content,
  .home-content {
    padding: 1.25rem;
  }
}
@media (max-width: 640px) {
  .sidebar {
    width: 100% !important;
    background: var(--app-surface);
  }
  .main-menu {
    padding: 0 0.25rem;
  }
  .main-menu :deep(.el-menu-item) {
    margin: 0;
    min-height: var(--mobile-nav-height);
    border-radius: 0;
  }
  .main-menu :deep(.el-menu-item) {
    color: var(--app-secondary);
  }
  .main-menu :deep(.el-menu-item:hover) {
    background: var(--app-tint);
    color: var(--app-primary);
  }
  .main-menu :deep(.el-menu-item.is-active) {
    background: #edf2fa;
    color: var(--app-primary-hover);
    box-shadow: inset 0 2px var(--app-primary);
  }
  .topbar {
    padding: 0.875rem 1.125rem;
    gap: 0.75rem;
  }
  .content,
  .home-content {
    padding: 1.25rem 1rem calc(var(--mobile-nav-height) + 1.5rem + env(safe-area-inset-bottom));
  }
}
/* Phones: one compact top bar row; the user name stays available to assistive technology and as a tooltip. */
@media (max-width: 640px) and (min-width: 381px) {
  .topbar {
    flex-wrap: nowrap;
    min-height: 3.75rem;
    padding-top: 0.625rem;
    padding-bottom: 0.625rem;
  }
  .system-name {
    width: auto;
    flex: 1 1 auto;
    font-size: var(--text-base);
  }
  .system-name small {
    display: none;
  }
  .user-actions {
    width: auto;
    flex-wrap: nowrap;
    margin-left: auto;
    gap: 0.625rem;
  }
  .user-profile {
    padding-left: 0.625rem;
  }
  .user-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .logout-button {
    padding: 0.375rem 0.625rem;
  }
}
@media (max-width: 380px) {
  .content,
  .home-content {
    padding-left: 0.875rem;
    padding-right: 0.875rem;
  }
  .topbar {
    padding-left: 1rem;
    padding-right: 1rem;
  }
}
</style>
