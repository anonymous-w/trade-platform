<script setup lang="ts">
import { ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { login, errorMessage } from '../api/http';
import { offerPasswordSaving, supportsPasswordSaving } from '../api/passwordManager';
const router = useRouter(),
  route = useRoute();
const username = ref(''),
  password = ref(''),
  loading = ref(false);
const savePassword = ref(false),
  canSavePassword = supportsPasswordSaving();
async function submit(event: Event) {
  if (loading.value) return;
  // Read native form values too: some password managers autofill without a Vue input event.
  if (event.target instanceof HTMLFormElement) {
    const form = new FormData(event.target);
    username.value = String(form.get('username') ?? username.value);
    password.value = String(form.get('password') ?? password.value);
  }
  if (!username.value || !password.value)
    return ElMessage.warning({ message: 'ユーザー名とパスワードを入力してください', grouping: true });
  loading.value = true;
  try {
    await login(username.value, password.value);
    if (savePassword.value && canSavePassword) offerPasswordSaving(username.value, password.value);
    ElMessage.success('ログインしました');
    await router.replace(
      typeof route.query.redirect === 'string' &&
        route.query.redirect.startsWith('/') &&
        !route.query.redirect.startsWith('//') &&
        !route.query.redirect.startsWith('/login')
        ? route.query.redirect
        : '/home'
    );
    password.value = '';
  } catch (e) {
    ElMessage.error({ message: errorMessage(e), grouping: true });
  } finally {
    loading.value = false;
  }
}
</script>
<template>
  <main class="login-wrap">
    <section class="login-card" aria-labelledby="login-system-title">
      <header class="login-brand">
        <img class="login-brand-logo" src="../assets/snk-logo.png" alt="SNK" width="160" height="80" />
        <h1 id="login-system-title" class="login-system-title">輸出管理システム</h1>
        <p class="login-system-subtitle" lang="en">EXPORT MANAGEMENT SYSTEM</p>
      </header>
      <h2 class="login-heading">ログイン</h2>
      <el-alert
        v-if="route.query.expired"
        title="セッションが切れました。再度ログインしてください。"
        type="warning"
        :closable="false"
      />
      <el-alert
        v-if="route.query.unavailable"
        title="サーバーに接続できません。起動状態を確認してください。"
        type="error"
        :closable="false"
      />
      <el-form
        id="login-form"
        name="login"
        action="/api/auth/login"
        method="post"
        autocomplete="on"
        class="login-form"
        @submit.prevent="submit"
        label-position="top"
      >
        <el-form-item label="ユーザーID" for="login-user-id">
          <el-input
            id="login-user-id"
            name="username"
            v-model="username"
            autocomplete="username"
            autocapitalize="none"
            :spellcheck="false"
            placeholder="ユーザーIDを入力"
            size="large"
          />
        </el-form-item>
        <el-form-item label="パスワード" for="login-password">
          <el-input
            id="login-password"
            name="password"
            v-model="password"
            type="password"
            show-password
            autocomplete="current-password"
            placeholder="パスワードを入力"
            size="large"
          />
        </el-form-item>
        <div class="login-password-options">
          <el-checkbox v-if="canSavePassword" v-model="savePassword" :disabled="loading">パスワードを保存</el-checkbox>
          <p v-else class="password-save-help">パスワードの保存にはブラウザーのパスワード管理機能をご利用ください。</p>
        </div>
        <el-button type="primary" native-type="submit" size="large" :loading="loading" class="full-width"
          >ログイン</el-button
        >
      </el-form>
    </section>
  </main>
</template>

<style scoped>
.login-wrap {
  min-height: 100vh;
  min-height: 100dvh;
  padding: 24px 16px;
}
.login-card {
  width: 480px;
  max-width: 100%;
  padding: 32px;
  border-radius: 20px;
}
.login-brand {
  padding-bottom: 28px;
  border-bottom: 1px solid var(--app-border);
  text-align: center;
}
.login-brand-logo {
  display: block;
  width: 128px;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
.login-system-title {
  margin: 18px 0 8px;
  color: var(--app-brand);
  font-size: 25px;
  font-weight: 700;
  line-height: 1.5;
}
.login-system-subtitle {
  margin: 0;
  color: var(--app-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.6;
  letter-spacing: 0.02em;
  overflow-wrap: anywhere;
}
.login-card .login-heading {
  margin: 28px 0 16px;
  font-size: 20px;
  line-height: 1.5;
}
.login-card .el-alert {
  margin-bottom: 16px;
}
.login-card .login-form {
  margin-top: 0;
}
.login-form :deep(.el-form-item__label) {
  color: var(--app-secondary);
  font-weight: 600;
}
.login-form :deep(.el-input__wrapper) {
  min-height: 44px;
  padding-right: 18px;
  padding-left: 18px;
  border-radius: 999px;
}
.login-form .el-button {
  height: 44px;
  border-radius: 999px;
  font-weight: 700;
}
.login-password-options {
  margin: 0 0 18px;
  min-width: 0;
}
.login-password-options .el-checkbox {
  height: auto;
  max-width: 100%;
  margin: 0;
  white-space: normal;
  align-items: flex-start;
}
.login-password-options :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.6;
  font-size: 0.8125rem;
}
.login-password-options :deep(.el-checkbox__input) {
  margin-top: 3px;
}
.password-save-help {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.6;
  color: var(--app-secondary);
}
@media (max-width: 480px) {
  .login-card {
    padding: 28px 24px;
  }
  .login-system-title {
    font-size: 22px;
  }
}
</style>

<style scoped>
.login-wrap {
  background: radial-gradient(ellipse at 20% 10%, #e8edf5, transparent 60%), var(--app-background);
}
.login-card {
  border-color: var(--app-border);
  box-shadow: 0 18px 64px #1739500f;
  border-radius: 18px;
}
.login-system-title {
  font-size: clamp(1.375rem, 1.1rem + 0.6vw, 1.625rem);
  letter-spacing: 0.025em;
}
.login-system-subtitle {
  letter-spacing: 0.08em;
  font-size: 0.6875rem;
}
.login-card .login-heading {
  font-size: 1.0625rem;
  font-weight: 600;
}
.login-form :deep(.el-input__wrapper) {
  border-radius: 9px;
  background: #fcfdff;
}
.login-form .el-button {
  border-radius: 9px;
  font-weight: 600;
}
</style>
