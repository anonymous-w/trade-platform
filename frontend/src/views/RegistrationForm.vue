<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { api, errorMessage, user, canImportData } from '../api/http';
import { emptyRegistration, registrationGroups } from '../registrationFields';
import { useUnsavedChanges } from '../composables/unsavedChanges';
const route = useRoute(),
  router = useRouter(),
  editing = computed(() => !!route.params.id);
const editable = ref(false),
  canWrite = computed(
    () => canImportData() && (!editing.value || !!user.value?.roles.includes('ROLE_ADMIN') || editable.value)
  );
const form = ref(emptyRegistration()),
  formRef = ref<FormInstance>(),
  version = ref<number>(),
  busy = ref(false),
  loaded = ref(false),
  failure = ref('');
const baseline = ref(JSON.stringify(form.value)),
  dirty = computed(() => loaded.value && JSON.stringify(form.value) !== baseline.value);
useUnsavedChanges(dirty, canWrite);
const rules: FormRules = {};
for (const field of registrationGroups.flatMap(g => g.fields))
  rules[field.key] = [
    {
      trigger: 'blur',
      validator: (_rule, value, callback) => {
        const text = String(value ?? '').trim();
        if (field.required && !text) return callback(new Error(field.label + 'を入力してください'));
        if (text && field.numeric && (!/^[0-9]{1,12}(\.[0-9]{1,6})?$/.test(text) || !/[1-9]/.test(text)))
          return callback(new Error('正の数値で入力してください（小数6桁まで）'));
        if (text && field.max && text.length > field.max)
          return callback(new Error(field.max + '文字以内で入力してください'));
        if (/[\u0000-\u001f\u007f]/.test(text)) return callback(new Error('制御文字は使用できません'));
        callback();
      }
    }
  ];
async function load() {
  if (!editing.value) {
    loaded.value = true;
    return;
  }
  busy.value = true;
  failure.value = '';
  try {
    const data = await api<any>('/export-registrations/' + route.params.id);
    editable.value = data.canEdit === true;
    for (const key of Object.keys(form.value)) form.value[key] = data[key] == null ? '' : String(data[key]);
    version.value = data.version;
    baseline.value = JSON.stringify(form.value);
    loaded.value = true;
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function save() {
  if (busy.value || !loaded.value || !canWrite.value) return;
  if (!(await formRef.value?.validate().catch(() => false))) {
    await nextTick();
    const invalid = document.querySelector<HTMLInputElement>('#registration-form .el-form-item.is-error input');
    invalid?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth'
    });
    invalid?.focus({ preventScroll: true });
    return;
  }
  if (busy.value) return;
  busy.value = true;
  failure.value = '';
  try {
    const saved = await api<any>('/export-registrations' + (editing.value ? '/' + route.params.id : ''), {
      method: editing.value ? 'PUT' : 'POST',
      body: JSON.stringify({ ...form.value, version: version.value })
    });
    if (!saved.id) throw new Error('保存結果を確認できません。入力内容を控え、一覧を確認してください。');
    baseline.value = JSON.stringify(form.value);
    ElMessage.success(editing.value ? '更新しました' : '登録しました');
    await router.replace({
      path: '/registrations/' + saved.id,
      query: !editing.value || route.query.from === 'registration' ? { from: 'registration' } : {}
    });
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
function clear() {
  form.value = emptyRegistration();
  formRef.value?.clearValidate();
  failure.value = '';
}
function back() {
  void router.push(
    editing.value
      ? {
          path: '/registrations/' + route.params.id,
          query: route.query.from === 'registration' ? { from: 'registration' } : {}
        }
      : '/home'
  );
}
onMounted(load);
</script>
<template>
  <el-alert
    v-if="!canWrite"
    title="登録権限、または自分のデータであることを確認してください。"
    type="info"
    :closable="false"
  />
  <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon style="margin-bottom: 18px" />
  <el-form
    id="registration-form"
    ref="formRef"
    :model="form"
    :rules="rules"
    label-position="top"
    :disabled="busy || !canWrite || !loaded"
    @submit.prevent="save"
  >
    <section v-for="group in registrationGroups" :key="group.title" class="panel">
      <header class="panel-heading">{{ group.title }}</header>
      <div class="panel-body business-form-grid registration-grid">
        <el-form-item
          v-for="field in group.fields"
          :key="field.key"
          :label="field.label"
          :prop="field.key"
          :required="field.required"
          :for="'registration-' + field.key"
        >
          <el-input
            :id="'registration-' + field.key"
            v-model="form[field.key]"
            :maxlength="field.numeric ? 19 : field.max"
            :inputmode="field.numeric ? 'decimal' : undefined"
            :placeholder="field.required ? '入力してください' : '任意'"
          />
        </el-form-item>
      </div>
    </section>
  </el-form>
  <div class="registration-actions" role="group" aria-label="登録操作">
    <div class="secondary-actions">
      <el-button class="back-button" native-type="button" :disabled="busy" @click="back"
        ><svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="m8 5-5 5 5 5M3 10h13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        ><span>戻る</span></el-button
      ><span v-if="dirty" class="unsaved-status" role="status">未保存</span
      ><el-button v-if="failure && editing && !loaded" native-type="button" @click="load">再試行</el-button
      ><el-button v-if="failure" native-type="button" @click="router.push('/exports')">既存記録を確認</el-button>
    </div>
    <div class="primary-actions">
      <el-button class="clear-button" native-type="button" :disabled="busy || !canWrite || !loaded" @click="clear"
        >クリア</el-button
      ><el-button
        class="registration-submit"
        type="primary"
        native-type="submit"
        form="registration-form"
        :disabled="busy || !canWrite || !loaded"
        :loading="busy"
        >{{ editing ? '更新' : '登録' }}</el-button
      >
    </div>
  </div>
</template>
<style scoped>
.registration-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 16px 20px;
  margin-top: 4px;
  margin-bottom: 8px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
  box-shadow: 0 3px 12px #203b5204;
}
.secondary-actions,
.primary-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
}
.primary-actions {
  margin-left: auto;
}
.registration-actions :deep(.el-button) {
  min-height: 42px;
  height: auto;
  min-width: 96px;
  margin-left: 0;
  padding: 10px 20px;
  border-radius: 7px;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.5;
}
.registration-actions :deep(.el-button:focus-visible) {
  outline: 2px solid var(--app-focus);
  outline-offset: 3px;
}
.registration-actions .back-button {
  min-width: 80px;
  padding-left: 8px;
  padding-right: 12px;
  border-color: transparent;
  background: transparent;
  color: var(--app-secondary);
}
.back-button svg {
  width: 18px;
  height: 18px;
  margin-right: 7px;
  flex-shrink: 0;
}
.registration-actions .back-button:not(.is-disabled):hover {
  color: var(--app-primary);
  background: var(--app-tint);
  border-color: transparent;
}
.registration-actions .back-button.is-disabled {
  opacity: 0.45;
}
.registration-actions .clear-button {
  --el-button-border-color: #cedbe6;
  --el-button-text-color: var(--app-secondary);
}
.registration-actions .clear-button:not(.is-disabled):hover {
  color: var(--app-primary);
  border-color: #9bb4c9;
  background: #f6f9fc;
}
.registration-actions .registration-submit {
  min-width: 120px;
  font-weight: 600;
  --el-button-bg-color: var(--app-primary);
  --el-button-border-color: var(--app-primary);
  --el-button-hover-bg-color: var(--app-primary-hover);
  --el-button-hover-border-color: var(--app-primary-hover);
  --el-button-active-bg-color: var(--app-primary-hover);
  --el-button-active-border-color: var(--app-primary-hover);
}
.registration-actions .registration-submit:not(.is-disabled) {
  box-shadow: 0 3px 8px #1f405b14;
}
@media (max-width: 640px) {
  .registration-actions {
    padding: 12px;
    gap: 10px;
    border-radius: 8px;
  }
  .secondary-actions,
  .primary-actions {
    gap: 8px;
  }
  .registration-actions :deep(.el-button) {
    min-height: 44px;
    min-width: 64px;
    padding: 10px 12px;
    font-size: 0.8125rem;
  }
  .registration-actions .back-button {
    min-width: 58px;
    padding-left: 2px;
    padding-right: 6px;
  }
  .back-button svg {
    width: 16px;
    height: 16px;
    margin-right: 5px;
  }
  .registration-actions .registration-submit {
    min-width: 80px;
  }
}
</style>
<style scoped>
.registration-actions {
  position: sticky;
  bottom: 12px;
  z-index: 8;
  border-color: #dce5ed;
  box-shadow: 0 8px 32px #20384e12;
  background: #fff;
  padding: 14px 18px;
}
.unsaved-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.75rem;
  color: #78602f;
  white-space: nowrap;
}
.unsaved-status::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #ad853d;
}
@media (max-width: 640px) {
  .registration-actions {
    bottom: 0;
    padding: 10px;
    gap: 8px;
  }
  .unsaved-status {
    font-size: 0.6875rem;
    gap: 4px;
  }
  .secondary-actions {
    gap: 4px;
  }
}
@media print {
  .registration-actions {
    position: static;
    box-shadow: none;
  }
}
</style>

<style scoped>
.registration-grid {
  row-gap: 8px;
}
.registration-grid :deep(.el-form-item__error) {
  position: static;
  line-height: 1.6;
  padding-top: 6px;
}
.registration-grid :deep(.el-form-item__content) {
  display: block;
}
.registration-grid .el-form-item {
  margin-bottom: 14px;
}
</style>
