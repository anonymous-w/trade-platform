<script setup lang="ts">
import DetailPageActions from '../components/DetailPageActions.vue';
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { api, currentUser, errorMessage, user } from '../api/http';
import { passwordPlaceholder, passwordValidationMessage } from '../passwordRules';

const router = useRouter();
// An administrator set the password (new account or reset): it must be replaced before anything else.
const required = computed(() => !!user.value?.mustChangePassword);
const form = reactive({ current: '', next: '', confirm: '' }),
  formRef = ref<FormInstance>(),
  saving = ref(false),
  failure = ref('');
const rules: FormRules = {
  current: [{ required: true, message: '現在のパスワードを入力してください', trigger: 'blur' }],
  next: [
    { required: true, message: '新しいパスワードを入力してください', trigger: 'blur' },
    {
      trigger: 'blur',
      validator: (_r, value, done) => {
        const message = passwordValidationMessage(String(value ?? ''));
        if (message) return done(new Error(message));
        if (value === form.current) return done(new Error('現在のパスワードと異なるパスワードを入力してください'));
        done();
      }
    }
  ],
  confirm: [
    { required: true, message: '確認のため新しいパスワードを入力してください', trigger: 'blur' },
    {
      trigger: 'blur',
      validator: (_r, value, done) => (value === form.next ? done() : done(new Error('新しいパスワードが一致しません')))
    }
  ]
};
async function submit() {
  if (saving.value) return;
  failure.value = '';
  if (!(await formRef.value?.validate().catch(() => false))) return;
  saving.value = true;
  try {
    await api('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: form.current, newPassword: form.next })
    });
    Object.assign(form, { current: '', next: '', confirm: '' });
    await currentUser();
    ElMessage.success('パスワードを変更しました');
    await router.replace('/home');
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <DetailPageActions v-if="!required"
    ><el-button @click="router.push('/home')">ホームに戻る</el-button></DetailPageActions
  >
  <section class="panel password-change">
    <div class="panel-body">
      <el-alert
        v-if="required"
        title="管理者が設定したパスワードです。新しいパスワードに変更してください。"
        type="warning"
        :closable="false"
        show-icon
        class="password-alert"
      />
      <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon class="password-alert" />
      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="submit">
        <el-form-item label="現在のパスワード" prop="current" for="password-current">
          <el-input
            id="password-current"
            v-model="form.current"
            type="password"
            show-password
            autocomplete="current-password"
          />
        </el-form-item>
        <el-form-item label="新しいパスワード" prop="next" for="password-next">
          <el-input
            id="password-next"
            v-model="form.next"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="passwordPlaceholder"
          />
        </el-form-item>
        <el-form-item label="新しいパスワード（確認）" prop="confirm" for="password-confirm">
          <el-input
            id="password-confirm"
            v-model="form.confirm"
            type="password"
            show-password
            autocomplete="new-password"
          />
        </el-form-item>
        <el-button type="primary" native-type="submit" :loading="saving">変更する</el-button>
      </el-form>
    </div>
  </section>
</template>
<style scoped>
.password-change {
  max-width: 32rem;
}
.password-alert {
  margin-bottom: 18px;
}
</style>
