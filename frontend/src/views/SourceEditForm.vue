<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { api, errorMessage, user, canImportData } from '../api/http';
import { useUnsavedChanges } from '../composables/unsavedChanges';
import { multiplyAmounts } from '../decimalAmount';
import { businessToday, YEAR_DATE_HINT } from '../deadlineStatus';
const route = useRoute(),
  router = useRouter(),
  kind = route.path.startsWith('/monitor/') ? 'deadline' : String(route.params.kind),
  id = String(route.params.id),
  detailPath = kind === 'deadline' ? `/monitor/${id}` : `/exports/results/${kind}/${id}`,
  target =
    route.query.from === 'registration'
      ? { path: detailPath, query: { from: 'registration', type: kind === 'deadline' ? 'monitor' : 'invoice' } }
      : detailPath;
const meta = ref<any>(null),
  form = ref<Record<string, string>>({}),
  baseline = ref<Record<string, string>>({}),
  rules = reactive<FormRules>({}),
  formRef = ref<FormInstance>(),
  busy = ref(false),
  failure = ref('');
const canWrite = computed(canImportData),
  dirty = computed(() => !!meta.value && JSON.stringify(form.value) !== JSON.stringify(baseline.value));
const automaticTotal = ref(false),
  hydrating = ref(true);
watch(
  () => [form.value.quantity, form.value.unitPrice],
  () => {
    if (kind !== 'invoice-source' || hydrating.value) return;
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
async function load() {
  if (!canWrite.value) return;
  busy.value = true;
  hydrating.value = true;
  automaticTotal.value = false;
  try {
    const result = await api<any>(`/business-records/${kind}/${id}`);
    if (result.deleted) throw new Error('削除済みの明細です。詳細画面で復元してください。');
    if (!['source', 'invoice-source', 'deadline'].includes(kind)) throw new Error('対象の編集画面を確認してください。');
    for (const field of result.schema) {
      form.value[field.key] = result.fields[field.key] ?? '';
      rules[field.key] = [
        {
          trigger: 'blur',
          validator: (_r, value, done) => {
            const raw = String(value ?? '');
            if (raw === baseline.value[field.key]) return done();
            const s = raw.trim();
            if (field.required && !s) return done(new Error(field.label + 'を入力してください'));
            if (
              s &&
              field.numeric &&
              (!/^[0-9]{1,24}(\.[0-9]{1,30})?$/.test(s) || (!field.allowZero && !/[1-9]/.test(s)))
            )
              return done(new Error('数値で入力してください（単位・カンマなし）'));
            if (s.length > field.maxLength) return done(new Error(field.maxLength + '文字以内で入力してください'));
            done();
          }
        }
      ];
    }
    baseline.value = { ...form.value };
    meta.value = result;
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    hydrating.value = false;
    busy.value = false;
  }
}
async function save() {
  if (!canWrite.value || !meta.value || busy.value || !dirty.value) return;
  if (!(await formRef.value?.validate().catch(() => false))) return;
  busy.value = true;
  failure.value = '';
  try {
    const fields = Object.fromEntries(
      Object.entries(form.value).filter(([key, value]) => value !== baseline.value[key])
    );
    await api(`/business-records/${kind}/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        version: meta.value.version,
        fields,
        ...(kind === 'invoice-source' ? { calculateTotal: automaticTotal.value } : {})
      })
    });
    baseline.value = { ...form.value };
    ElMessage.success('更新しました');
    await router.replace(target);
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
function reset() {
  hydrating.value = true;
  automaticTotal.value = false;
  form.value = { ...baseline.value };
  hydrating.value = false;
  formRef.value?.clearValidate();
}
onMounted(load);
</script>
<template>
  <el-alert v-if="!canWrite" title="編集権限がありません。" type="info" :closable="false" />
  <el-alert v-if="failure" :title="failure" type="error" :closable="false" class="edit-message" />
  <template v-if="meta"
    ><section class="panel">
      <header class="panel-heading">
        {{ kind === 'deadline' ? '監視記録' : kind === 'source' ? 'パッキングリスト' : 'インボイス' }}明細の編集
      </header>
      <div class="panel-body">
        <p v-if="meta.fileName" class="edit-context">
          {{ meta.fileName }} · Excel {{ meta.sourceRow }} 行<span v-if="meta.currency"> · {{ meta.currency }}</span>
        </p>
        <p>
          {{
            kind === 'deadline'
              ? '年度ごとの期限日・予定日・完了日を修正できます。原資料（Excel）はそのまま保持します。'
              : kind === 'invoice-source'
                ? '数量・単価を変更すると明細金額を再計算します。金額は手動調整できます。'
                : meta.fileName
                  ? 'この明細のみを更新します。原Excelを保持し、金額・体積は自動計算しません。'
                  : 'この明細のみを更新します。金額・体積は自動計算しません。'
          }}
        </p>
        <el-form
          id="source-edit-form"
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          :disabled="busy"
          @submit.prevent="save"
          ><div
            class="business-form-grid registration-grid source-edit-grid"
            :class="{ 'deadline-edit-grid': kind === 'deadline' }"
          >
            <template v-for="field in meta.schema" :key="field.key">
              <div v-if="kind === 'deadline' && field.key === 'year1Text'" class="edit-grid-heading">
                年度別記録<small>{{ YEAR_DATE_HINT }}</small>
              </div>
              <div v-if="kind === 'deadline' && field.key === 'personInCharge'" class="edit-grid-heading">
                担当・条件
              </div>
              <el-form-item :label="field.label" :prop="field.key" :for="'source-edit-' + field.key"
                ><el-input
                  :id="'source-edit-' + field.key"
                  v-model="form[field.key]"
                  @input="edited(field.key)"
                  :maxlength="field.maxLength"
                  :inputmode="field.numeric ? 'decimal' : undefined"
                  :type="
                    field.date
                      ? 'date'
                      : !field.numeric &&
                          ([
                            'equipmentName',
                            'goods',
                            'modelNo',
                            'maker',
                            'contractParty',
                            'partName',
                            'conditions'
                          ].includes(field.key) ||
                            field.key.endsWith('Text'))
                        ? 'textarea'
                        : 'text'
                  "
                  :autosize="{ minRows: 1, maxRows: 4 }"
                  :max="field.key.endsWith('Completed') ? businessToday() : undefined" /></el-form-item
            ></template></div
        ></el-form>
      </div></section
  ></template>
  <div class="actions source-edit-actions">
    <el-button :disabled="busy" @click="router.push(target)">戻る</el-button
    ><el-button v-if="meta" :disabled="busy || !dirty" @click="reset">変更を取り消す</el-button
    ><el-button
      v-if="canWrite && meta"
      type="primary"
      native-type="submit"
      form="source-edit-form"
      :loading="busy"
      :disabled="!dirty"
      >更新</el-button
    ><el-button v-if="failure && !meta" @click="load">再試行</el-button>
  </div>
</template>
<style scoped>
.edit-message {
  margin-bottom: 18px;
}
.edit-context {
  overflow-wrap: anywhere;
}
.source-edit-grid {
  row-gap: 8px;
}
/* Monitoring: one row per year (record, due date, planned date, completion date). */
@media (min-width: 1101px) {
  .deadline-edit-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.edit-grid-heading {
  grid-column: 1 / -1;
  margin: 10px 0 2px;
  padding-top: 12px;
  border-top: 1px solid var(--app-divider);
  font-weight: 600;
  color: var(--app-brand);
}
.edit-grid-heading small {
  display: block;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--app-muted);
}
.source-edit-grid :deep(.el-form-item__error) {
  position: static;
  line-height: 1.6;
  padding-top: 6px;
}
.source-edit-grid :deep(.el-form-item__content) {
  display: block;
}
.source-edit-actions {
  justify-content: flex-end;
  padding: 16px;
  background: var(--app-surface);
  border: 1px solid var(--app-border);
  border-radius: 10px;
}
</style>
