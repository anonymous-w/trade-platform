<script setup lang="ts">
import { formatDateTime } from '../dateTime';
import ManagementSearchCard from '../components/ManagementSearchCard.vue';
import DetailPageActions from '../components/DetailPageActions.vue';
import TableHorizontalScroll from '../components/TableHorizontalScroll.vue';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { api, errorMessage, logout, query, user } from '../api/http';
import type { Paged, UserAuditRow, UserRow } from '../api/types';
import { passwordPlaceholder, passwordValidationMessage } from '../passwordRules';
const router = useRouter(),
  canManage = computed(() => user.value?.roles.includes('ROLE_ADMIN'));
const rows = ref<UserRow[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false),
  failure = ref(''),
  search = reactive({ keyword: '', role: '', status: 'all' });
let applied = { ...search },
  sequence = 0;
const dialog = ref(false),
  editing = ref(false),
  saving = ref(false),
  dialogError = ref(''),
  formRef = ref<FormInstance>(),
  form = reactive({
    userId: '',
    userName: '',
    email: '',
    roleCode: 'USER',
    enabled: true,
    importAllowed: false,
    password: '',
    version: 1
  });
const passwordDialog = ref(false),
  passwordTarget = ref<UserRow | null>(null),
  password = ref(''),
  passwordError = ref(''),
  resetting = ref(false);
const auditOpen = ref<string[]>([]),
  auditRows = ref<UserAuditRow[]>([]),
  auditTotal = ref(0),
  auditPage = ref(1),
  auditBusy = ref(false),
  auditError = ref('');
let auditSequence = 0;
const roles: Record<string, string> = { ADMIN: '管理者', USER: '一般ユーザー' },
  actions: Record<string, string> = {
    CREATE: '登録',
    UPDATE: '更新',
    PASSWORD_RESET: 'パスワード再設定',
    PASSWORD_CHANGE: 'パスワード変更'
  };
function validPassword(value: string) {
  return !passwordValidationMessage(value);
}
const rules: FormRules = {
  userId: [
    {
      trigger: 'blur',
      validator: (_r, value, done) =>
        editing.value || /^[A-Za-z0-9][A-Za-z0-9_.@-]{2,49}$/.test(value)
          ? done()
          : done(new Error('3〜50文字の半角英数字・記号（_ . @ -）で入力してください'))
    }
  ],
  userName: [{ required: true, message: '氏名を入力してください', trigger: 'blur' }],
  email: [
    {
      trigger: 'blur',
      validator: (_r, value, done) =>
        !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
          ? done()
          : done(new Error('メールアドレスの形式を確認してください'))
    }
  ],
  password: [
    {
      trigger: 'blur',
      validator: (_r, value, done) =>
        editing.value || validPassword(value) ? done() : done(new Error(passwordValidationMessage(value)))
    }
  ]
};
async function load() {
  if (!canManage.value) return;
  const current = ++sequence;
  busy.value = true;
  failure.value = '';
  try {
    const data = await api<Paged<UserRow>>('/admin/users?' + query({ ...applied, page: page.value - 1 }));
    if (current !== sequence) return;
    const last = Math.max(1, Math.ceil(data.total / 20));
    if (page.value > last) {
      page.value = last;
      await load();
      return;
    }
    rows.value = data.rows;
    total.value = data.total;
  } catch (e) {
    if (current === sequence) {
      failure.value = errorMessage(e);
      rows.value = [];
      total.value = 0;
    }
  } finally {
    if (current === sequence) busy.value = false;
  }
}
function submitSearch() {
  applied = { ...search };
  page.value = 1;
  void load();
}
function clearSearch() {
  Object.assign(search, { keyword: '', role: '', status: 'all' });
  submitSearch();
}
function open(row?: UserRow) {
  editing.value = !!row;
  Object.assign(form, {
    userId: row?.userId || '',
    userName: row?.userName || '',
    email: row?.email || '',
    roleCode: row?.roleCode || 'USER',
    enabled: row?.enabled ?? true,
    importAllowed: row?.importAllowed ?? false,
    password: '',
    version: row?.version || 1
  });
  dialogError.value = '';
  dialog.value = true;
  formRef.value?.clearValidate();
}
async function save() {
  if (saving.value || !canManage.value || !(await formRef.value?.validate().catch(() => false))) return;
  saving.value = true;
  dialogError.value = '';
  try {
    const original = rows.value.find(row => row.userId === form.userId);
    if (
      editing.value &&
      original &&
      (original.roleCode !== form.roleCode ||
        original.enabled !== form.enabled ||
        !!original.importAllowed !== form.importAllowed)
    )
      await ElMessageBox.confirm('変更後、このユーザーは再ログインが必要です。', 'ロール・状態の変更', {
        customClass: 'record-confirm-dialog',
        confirmButtonText: '変更する',
        cancelButtonText: 'キャンセル',
        type: 'warning'
      });
    const { password: secret, ...profile } = form;
    await api('/admin/users' + (editing.value ? '/' + encodeURIComponent(form.userId) : ''), {
      method: editing.value ? 'PUT' : 'POST',
      body: JSON.stringify(editing.value ? profile : { ...profile, password: secret })
    });
    form.password = '';
    dialog.value = false;
    ElMessage.success(editing.value ? '更新しました' : 'ユーザーを登録しました');
    await load();
    void loadAudit();
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function openPassword(row: UserRow) {
  passwordTarget.value = row;
  password.value = '';
  passwordError.value = '';
  passwordDialog.value = true;
}
async function resetPassword() {
  const target = passwordTarget.value;
  if (resetting.value || !canManage.value || !target) return;
  if (!validPassword(password.value)) {
    passwordError.value = passwordValidationMessage(password.value);
    return;
  }
  resetting.value = true;
  passwordError.value = '';
  try {
    await ElMessageBox.confirm(
      target.userId + ' のパスワードを再設定します。既存のログインは無効になります。',
      'パスワード再設定の確認',
      {
        customClass: 'record-confirm-dialog',
        confirmButtonText: '再設定する',
        cancelButtonText: 'キャンセル',
        type: 'warning'
      }
    );
    await api('/admin/users/' + encodeURIComponent(target.userId) + '/password', {
      method: 'POST',
      body: JSON.stringify({ password: password.value, version: target.version })
    });
    password.value = '';
    passwordDialog.value = false;
    ElMessage.success('パスワードを再設定しました');
    if (target.userId === user.value?.username) {
      await logout();
      await router.replace('/login');
      return;
    }
    await load();
    void loadAudit();
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') passwordError.value = errorMessage(e);
  } finally {
    resetting.value = false;
  }
}
async function loadAudit() {
  if (!auditOpen.value.length || !canManage.value) return;
  const current = ++auditSequence;
  auditBusy.value = true;
  auditError.value = '';
  try {
    const data = await api<Paged<UserAuditRow>>('/admin/users/history?' + query({ page: auditPage.value - 1 }));
    if (current === auditSequence) {
      auditRows.value = data.rows;
      auditTotal.value = data.total;
    }
  } catch (e) {
    if (current === auditSequence) auditError.value = errorMessage(e);
  } finally {
    if (current === auditSequence) auditBusy.value = false;
  }
}
function changes(row: UserAuditRow) {
  if (row.action === 'PASSWORD_RESET') return 'パスワードを再設定';
  if (row.action === 'PASSWORD_CHANGE') return '本人がパスワードを変更';
  try {
    const values = (value: unknown): Record<string, unknown> =>
        (typeof value === 'string' ? JSON.parse(value) : value) || {},
      before = values(row.before_values),
      after = values(row.after_values);
    const labels: Record<string, string> = {
      userName: '氏名',
      email: 'メール',
      roleCode: 'ロール',
      enabled: 'アカウント状態',
      importAllowed: '登録・取込み'
    };
    const show = (key: string, value: unknown) =>
      value == null
        ? '—'
        : key === 'roleCode'
          ? roles[String(value)] || String(value)
          : key === 'enabled'
            ? value
              ? '利用可能'
              : '利用停止'
            : key === 'importAllowed'
              ? value
                ? '許可'
                : '許可なし'
              : String(value);
    return (
      Object.keys(labels)
        .filter(key => before[key] !== after[key])
        .map(key => labels[key] + ': ' + show(key, before[key]) + ' → ' + show(key, after[key]))
        .join(' / ') || '変更なし'
    );
  } catch {
    return '—';
  }
}
onMounted(load);
</script>
<template>
  <el-alert v-if="!canManage" title="ユーザー管理には管理者権限が必要です。" type="info" :closable="false" />
  <template v-else>
    <DetailPageActions
      ><el-button type="primary" @click="open()">ユーザー追加</el-button
      ><el-button @click="router.push('/home')">ホームに戻る</el-button></DetailPageActions
    >
    <ManagementSearchCard layout="users">
      <el-form class="user-search management-search-fields" label-position="top" @submit.prevent="submitSearch"
        ><el-form-item label="ユーザーID・氏名・メール" for="user-keyword"
          ><el-input id="user-keyword" v-model="search.keyword" maxlength="200" clearable /></el-form-item
        ><el-form-item label="ロール" for="user-role-filter"
          ><el-select id="user-role-filter" v-model="search.role" placeholder="すべて"
            ><el-option label="すべて" value="" /><el-option
              v-for="(label, key) in roles"
              :key="key"
              :label="label"
              :value="key" /></el-select></el-form-item
        ><el-form-item label="アカウント状態" for="user-status-filter"
          ><el-select id="user-status-filter" v-model="search.status"
            ><el-option label="すべて" value="all" /><el-option label="利用可能" value="enabled" /><el-option
              label="利用停止"
              value="disabled" /></el-select
        ></el-form-item>
        <div class="user-search-actions management-search-actions">
          <el-button native-type="button" @click="clearSearch">クリア</el-button
          ><el-button type="primary" native-type="submit" :loading="busy">検索</el-button>
        </div></el-form
      >
    </ManagementSearchCard>
    <section class="panel">
      <div class="panel-body">
        <el-alert v-if="failure" :title="failure" type="error" :closable="false" />
        <TableHorizontalScroll class="business-table-wrap"
          ><el-table :data="rows" v-loading="busy" row-key="userId" border empty-text="該当するユーザーがありません"
            ><el-table-column prop="userId" label="ユーザーID" min-width="160" show-overflow-tooltip /><el-table-column
              prop="userName"
              label="氏名"
              min-width="140"
              show-overflow-tooltip
            /><el-table-column label="ロール" min-width="120"
              ><template #default="s">{{ roles[s.row.roleCode] || '—' }}</template></el-table-column
            ><el-table-column label="アカウント状態" width="100"
              ><template #default="s"
                ><el-tag :type="!s.row.enabled ? 'info' : s.row.locked ? 'warning' : 'success'" effect="plain">{{
                  !s.row.enabled ? '利用停止' : s.row.locked ? '一時ロック' : '利用可能'
                }}</el-tag>
                <div v-if="s.row.enabled && s.row.mustChangePassword" class="password-pending">
                  パスワード変更待ち
                </div></template
              ></el-table-column
            ><el-table-column label="登録・取込み" width="110"
              ><template #default="s">{{
                s.row.roleCode === 'ADMIN' || s.row.importAllowed ? '許可' : '—'
              }}</template></el-table-column
            ><el-table-column label="メール" min-width="180" show-overflow-tooltip
              ><template #default="s">{{ s.row.email || '—' }}</template></el-table-column
            ><el-table-column label="最終ログイン" min-width="165"
              ><template #default="s">{{ formatDateTime(s.row.lastLoginAt) }}</template></el-table-column
            ><el-table-column label="操作" width="215" fixed="right"
              ><template #default="s"
                ><div class="user-row-actions">
                  <el-button size="small" @click="open(s.row)">編集</el-button
                  ><el-button size="small" @click="openPassword(s.row)">パスワード再設定</el-button>
                </div></template
              ></el-table-column
            ></el-table
          ></TableHorizontalScroll
        >
        <div class="user-pagination">
          <el-button v-if="failure" @click="load">再試行</el-button
          ><el-pagination
            v-model:current-page="page"
            :total="total"
            :page-size="20"
            :pager-count="5"
            layout="total,prev,pager,next"
            @current-change="load"
          />
        </div>
      </div>
    </section>
    <el-collapse class="management-history" v-model="auditOpen" @change="loadAudit"
      ><el-collapse-item title="ユーザー管理の操作履歴" name="audit"
        ><template v-if="auditOpen.length"
          ><el-alert v-if="auditError" :title="auditError" type="error" :closable="false" /><TableHorizontalScroll
            class="business-table-wrap"
            ><el-table :data="auditRows" v-loading="auditBusy" border empty-text="操作履歴はありません"
              ><el-table-column label="日時" min-width="175"
                ><template #default="s">{{ formatDateTime(s.row.changed_at) }}</template></el-table-column
              ><el-table-column prop="changed_by" label="操作者" min-width="130" /><el-table-column
                prop="target_user_id"
                label="対象ユーザー"
                min-width="150"
              /><el-table-column label="操作" min-width="150"
                ><template #default="s">{{ actions[s.row.action] }}</template></el-table-column
              ><el-table-column label="変更内容" min-width="320"
                ><template #default="s">{{ changes(s.row) }}</template></el-table-column
              ></el-table
            ></TableHorizontalScroll
          >
          <div class="user-pagination">
            <el-button v-if="auditError" @click="loadAudit">再試行</el-button
            ><el-pagination
              v-model:current-page="auditPage"
              :total="auditTotal"
              :page-size="20"
              :pager-count="5"
              layout="total,prev,pager,next"
              @current-change="loadAudit"
            /></div></template></el-collapse-item
    ></el-collapse>
    <el-dialog
      v-model="dialog"
      :title="editing ? 'ユーザー編集' : 'ユーザー追加'"
      width="min(560px,94vw)"
      top="5vh"
      append-to-body
      class="user-management-dialog"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      @closed="form.password = ''"
    >
      <el-alert v-if="dialogError" :title="dialogError" type="error" :closable="false" class="user-dialog-error" />
      <el-form
        id="user-profile-form"
        ref="formRef"
        :model="form"
        :rules="rules"
        :disabled="saving"
        label-position="top"
        @submit.prevent="save"
        ><div class="user-form-grid">
          <el-form-item label="ユーザーID" prop="userId" for="managed-user-id" required
            ><el-input
              id="managed-user-id"
              v-model="form.userId"
              maxlength="50"
              :disabled="editing"
              autocomplete="off" /></el-form-item
          ><el-form-item label="氏名" prop="userName" for="managed-user-name" required
            ><el-input id="managed-user-name" v-model="form.userName" maxlength="100" /></el-form-item
          ><el-form-item label="ロール" for="managed-user-role" required
            ><el-select id="managed-user-role" v-model="form.roleCode"
              ><el-option
                v-for="(label, key) in roles"
                :key="key"
                :label="label"
                :value="key"
                :disabled="editing && form.userId === user?.username && key !== 'ADMIN'" /></el-select></el-form-item
          ><el-form-item label="アカウント状態" for="managed-user-status" required
            ><el-select id="managed-user-status" v-model="form.enabled"
              ><el-option label="利用可能" :value="true" /><el-option
                label="利用停止"
                :value="false"
                :disabled="editing && form.userId === user?.username" /></el-select></el-form-item
          ><el-form-item v-if="form.roleCode === 'USER'" label="権限" class="user-full-field"
            ><el-checkbox v-model="form.importAllowed">登録・取込みを許可</el-checkbox
            ><span class="own-edit-permission">自分のデータを編集できます</span></el-form-item
          ><el-form-item label="メールアドレス" prop="email" for="managed-user-email" class="user-full-field"
            ><el-input id="managed-user-email" v-model="form.email" maxlength="254" autocomplete="off" /></el-form-item
          ><el-form-item
            v-if="!editing"
            label="初期パスワード"
            prop="password"
            for="managed-user-password"
            class="user-full-field"
            required
            ><el-input
              id="managed-user-password"
              v-model="form.password"
              type="password"
              show-password
              autocomplete="new-password"
              :placeholder="passwordPlaceholder"
          /></el-form-item></div
      ></el-form>
      <template #footer
        ><el-button :disabled="saving" @click="dialog = false">キャンセル</el-button
        ><el-button type="primary" native-type="submit" form="user-profile-form" :loading="saving">{{
          editing ? '更新' : '登録'
        }}</el-button></template
      >
    </el-dialog>
    <el-dialog
      v-model="passwordDialog"
      title="パスワード再設定"
      width="min(460px,94vw)"
      append-to-body
      :close-on-click-modal="false"
      :show-close="!resetting"
      :close-on-press-escape="!resetting"
      @closed="password = ''"
    >
      <p class="password-target">{{ passwordTarget?.userId }}</p>
      <el-alert
        v-if="passwordError"
        :title="passwordError"
        type="error"
        :closable="false"
        class="user-dialog-error"
      /><el-form id="reset-user-password" label-position="top" :disabled="resetting" @submit.prevent="resetPassword"
        ><el-form-item label="新しいパスワード" for="reset-user-password-input" required
          ><el-input
            id="reset-user-password-input"
            v-model="password"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="passwordPlaceholder" /></el-form-item></el-form
      ><template #footer
        ><el-button :disabled="resetting" @click="passwordDialog = false">キャンセル</el-button
        ><el-button type="primary" native-type="submit" form="reset-user-password" :loading="resetting"
          >再設定</el-button
        ></template
      >
    </el-dialog>
  </template>
</template>
<style scoped>
.password-pending {
  margin-top: 4px;
  font-size: var(--text-xs);
  color: var(--app-secondary);
}
.user-row-actions,
.user-pagination {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.user-row-actions > .el-button,
.user-search-actions > .el-button {
  margin-left: 0;
}
.user-search .el-select,
.user-form-grid .el-select {
  width: 100%;
}
.user-pagination {
  justify-content: flex-end;
  margin-top: 16px;
}
.user-pagination .el-pagination {
  max-width: 100%;
}
.user-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 16px;
}
.user-form-grid .el-form-item {
  min-width: 0;
}
.user-full-field {
  grid-column: 1/-1;
}
.user-form-grid :deep(.el-form-item__error) {
  position: static;
  line-height: 1.6;
  padding-top: 5px;
}
.user-form-grid :deep(.el-form-item__content) {
  display: block;
}
.user-dialog-error {
  margin-bottom: 16px;
}
.password-target {
  margin-top: 0;
  font-weight: 600;
  color: var(--app-brand);
  overflow-wrap: anywhere;
}
@media (max-width: 640px) {
  .user-form-grid {
    grid-template-columns: 1fr;
  }
  .user-full-field {
    grid-column: auto;
  }
}
</style>
<style>
.user-management-dialog.el-dialog {
  display: flex;
  flex-direction: column;
  max-height: 90vh;
  max-height: 90dvh;
}
.user-management-dialog > .el-dialog__body {
  min-height: 0;
  overflow: auto;
}
</style>

<style scoped>
.own-edit-permission {
  display: block;
  font-size: var(--text-sm);
  line-height: 1.6;
}
.user-form-grid .user-full-field:has(.own-edit-permission) :deep(.el-form-item__content) {
  display: block;
}
</style>
