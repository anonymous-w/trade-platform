<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { api, canImportData, errorMessage } from '../api/http';
import { emptyManual, manualGroups, type ManualType } from '../manualRegistrationFields';
import { multiplyAmounts } from '../decimalAmount';
import { useUnsavedChanges } from '../composables/unsavedChanges';
import { businessToday } from '../deadlineStatus';
import DetailPageActions from '../components/DetailPageActions.vue';
import BackButton from '../components/BackButton.vue';
const props = defineProps<{ kind: ManualType }>(),
  router = useRouter(),
  form = ref(emptyManual(props.kind)),
  formRef = ref<FormInstance>(),
  busy = ref(false),
  failure = ref(''),
  canWrite = computed(canImportData),
  baseline = ref(JSON.stringify(form.value)),
  dirty = computed(() => JSON.stringify(form.value) !== baseline.value);
const groups = manualGroups[props.kind],
  rules: FormRules = {};
const automaticTotal = ref(false);
watch(
  () => [form.value.quantity, form.value.unitPrice],
  () => {
    if (props.kind !== 'invoice') return;
    const product = multiplyAmounts(form.value.quantity || '', form.value.unitPrice || '');
    if (product !== null) {
      form.value.total = product;
      automaticTotal.value = true;
    } else if (automaticTotal.value) {
      form.value.total = '';
      automaticTotal.value = false;
    }
  },
  { flush: 'sync' }
);
function edited(key: string) {
  if (key === 'total') automaticTotal.value = false;
}
useUnsavedChanges(dirty, canWrite);
for (const field of groups.flatMap(group => group.fields))
  rules[field.key] = [
    {
      trigger: 'blur',
      validator: (_rule, value, done) => {
        const raw = String(value ?? ''),
          s = raw.trim();
        if (field.required && !s) return done(new Error(field.label + 'を入力してください'));
        if (
          s &&
          field.numeric &&
          (!/^[0-9]{1,24}(\.[0-9]{1,30})?$/.test(s) ||
            s.replace('.', '').replace(/^0+/, '').length > 40 ||
            (!field.zero && !/[1-9]/.test(s)))
        )
          return done(new Error('数値で入力してください（単位・カンマなし）'));
        if (s.length > (field.max || 4000)) return done(new Error((field.max || 4000) + '文字以内で入力してください'));
        if (field.key === 'currencyCode' && !/^[A-Z]{3}$/.test(s))
          return done(new Error('JPYなど3文字の英大文字で入力してください'));
        if (field.key === 'contractNo' && /[\r\n\t]/.test(s)) return done(new Error('契約番号は1行で入力してください'));
        if (
          s &&
          field.date &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(s) ||
            Number.isNaN(Date.parse(s)) ||
            new Date(s).toISOString().slice(0, 10) !== s)
        )
          return done(new Error('有効な年月日を入力してください'));
        if (field.key === 'validUntil' && s && form.value.permitDate && s < form.value.permitDate)
          return done(new Error('有効期限は許可日以降で入力してください'));
        done();
      }
    }
  ];
async function save() {
  if (busy.value || !canWrite.value) return;
  if (!(await formRef.value?.validate().catch(() => false))) {
    await nextTick();
    const input = document.querySelector<HTMLInputElement>(
      '#manual-registration-form .is-error input, #manual-registration-form .is-error textarea'
    );
    input?.scrollIntoView({ block: 'center' });
    input?.focus({ preventScroll: true });
    return;
  }
  busy.value = true;
  failure.value = '';
  try {
    const saved = await api<any>('/manual-registrations/' + props.kind, {
      method: 'POST',
      body: JSON.stringify({ fields: form.value, calculateTotal: props.kind === 'invoice' && automaticTotal.value })
    });
    if (!saved.id) throw new Error('保存結果を確認できません');
    baseline.value = JSON.stringify(form.value);
    ElMessage.success('登録しました');
    await router.replace({
      path: props.kind === 'monitor' ? '/monitor/' + saved.id : '/exports/results/invoice-source/' + saved.id,
      query: { from: 'registration', type: props.kind }
    });
  } catch (e) {
    failure.value = errorMessage(e);
    ElMessage.error(failure.value);
  } finally {
    busy.value = false;
  }
}
function clear() {
  automaticTotal.value = false;
  form.value = emptyManual(props.kind);
  formRef.value?.clearValidate();
  failure.value = '';
}
</script>
<template>
  <el-alert v-if="!canWrite" title="登録権限がありません。" type="info" :closable="false" />
  <el-alert
    v-if="failure"
    :title="failure"
    type="error"
    :closable="false"
    show-icon
    class="manual-registration-error"
  />
  <el-form
    id="manual-registration-form"
    ref="formRef"
    :model="form"
    :rules="rules"
    label-position="top"
    :disabled="busy || !canWrite"
    @submit.prevent="save"
  >
    <section v-for="group in groups" :key="group.title" class="panel">
      <header class="panel-heading">
        {{ group.title }}
      </header>
      <div class="panel-body business-form-grid manual-registration-grid">
        <el-form-item
          v-for="field in group.fields"
          :key="field.key"
          :label="field.label"
          :prop="field.key"
          :required="field.required"
          :for="'manual-' + field.key"
          ><el-select
            v-if="field.key === 'currencyCode'"
            :id="'manual-' + field.key"
            v-model="form[field.key]"
            filterable
            allow-create
            default-first-option
            ><el-option label="JPY（円）" value="JPY" /><el-option label="USD（米ドル）" value="USD" /><el-option
              label="EUR（ユーロ）"
              value="EUR" /><el-option label="CNY（人民元）" value="CNY" /></el-select
          ><el-input
            v-else
            :id="'manual-' + field.key"
            v-model="form[field.key]"
            @input="edited(field.key)"
            :type="field.date ? 'date' : field.multiline ? 'textarea' : 'text'"
            :max="field.key.endsWith('Completed') ? businessToday() : undefined"
            :autosize="{ minRows: 1, maxRows: 4 }"
            :maxlength="field.numeric ? 55 : field.max || 4000"
            :inputmode="field.numeric ? 'decimal' : undefined"
            :placeholder="field.required ? '入力してください' : '任意'"
        /></el-form-item>
      </div>
    </section>
  </el-form>
  <DetailPageActions><BackButton :disabled="busy" @click="router.push('/home')" /></DetailPageActions>
  <div class="manual-registration-actions">
    <div>
      <span v-if="dirty" class="manual-unsaved" role="status">未保存</span
      ><el-button class="clear-button" :disabled="busy || !canWrite" @click="clear">クリア</el-button
      ><el-button
        class="registration-submit"
        type="primary"
        native-type="submit"
        form="manual-registration-form"
        :loading="busy"
        :disabled="busy || !canWrite"
        >登録</el-button
      >
    </div>
  </div>
</template>
<style scoped>
.manual-registration-error {
  margin-bottom: 18px;
}
.manual-registration-grid {
  row-gap: 8px;
}
.manual-registration-grid .el-form-item {
  min-width: 0;
  margin-bottom: 14px;
}
.manual-registration-grid .el-select {
  width: 100%;
}
.manual-registration-grid :deep(.el-form-item__error) {
  position: static;
  line-height: 1.6;
  padding-top: 6px;
}
.manual-registration-grid :deep(.el-form-item__content) {
  display: block;
}
.manual-registration-actions {
  position: sticky;
  bottom: 12px;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 14px 18px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
  box-shadow: 0 8px 32px #20384e12;
}
.manual-registration-actions > div {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.manual-registration-actions .el-button {
  margin: 0;
  min-height: 42px;
  min-width: 80px;
  border-radius: 7px;
}
.manual-unsaved {
  font-size: 0.75rem;
  color: #78602f;
}
@media (max-width: 640px) {
  .manual-registration-actions {
    bottom: 0;
    padding: 10px;
    gap: 8px;
  }
  .manual-registration-actions .el-button {
    min-width: 64px;
  }
  .manual-registration-actions > div {
    gap: 8px;
  }
}
/* Same action bar as the packing-list form (sizes, colours, unsaved marker). */
.manual-registration-actions .el-button {
  min-width: 96px;
  height: auto;
  padding: 10px 20px;
  font-size: 0.875rem;
  font-weight: 500;
  line-height: 1.5;
}
.manual-registration-actions .clear-button {
  --el-button-border-color: #cedbe6;
  --el-button-text-color: var(--app-secondary);
}
.manual-registration-actions .clear-button:not(.is-disabled):hover {
  color: var(--app-primary);
  border-color: #9bb4c9;
  background: #f6f9fc;
}
.manual-registration-actions .registration-submit {
  min-width: 120px;
  font-weight: 600;
}
.manual-registration-actions .registration-submit:not(.is-disabled) {
  box-shadow: 0 3px 8px #1f405b14;
}
.manual-unsaved {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.manual-unsaved::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #ad853d;
}
@media (max-width: 640px) {
  .manual-registration-actions .el-button {
    min-height: 44px;
    min-width: 64px;
    padding: 10px 12px;
    font-size: 0.8125rem;
  }
  .manual-registration-actions .registration-submit {
    min-width: 80px;
  }
  .manual-unsaved {
    font-size: 0.6875rem;
    gap: 4px;
  }
}
</style>
