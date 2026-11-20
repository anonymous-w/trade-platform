<script setup lang="ts">
import DetailPageActions from '../components/DetailPageActions.vue';
import BackButton from '../components/BackButton.vue';
import PageBottomBar from '../components/PageBottomBar.vue';
import { useDetailColumns } from '../composables/detailColumns';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, user } from '../api/http';
import { displayValue } from '../api/display';
import { registrationGroups } from '../registrationFields';
import RecordActions from '../components/RecordActions.vue';
import { usePageNavigation } from '../composables/pageNavigation';
const detailColumns = useDetailColumns();
const route = useRoute(),
  router = useRouter(),
  record = ref<any>(null),
  busy = ref(false),
  failure = ref('');
const canWrite = computed(() => user.value?.roles.includes('ROLE_ADMIN') || record.value?.canEdit === true),
  { listTarget } = usePageNavigation();
const fromRegistration = computed(() => route.query.from === 'registration');
async function load() {
  busy.value = true;
  failure.value = '';
  try {
    record.value = await api('/export-registrations/' + route.params.id);
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>
<template>
  <div v-loading="busy">
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" />
    <template v-if="record">
      <section v-for="group in registrationGroups" :key="group.title" class="panel">
        <header class="panel-heading">{{ group.title }}</header>
        <div class="panel-body">
          <el-descriptions :column="detailColumns" border
            ><el-descriptions-item v-for="field in group.fields" :key="field.key" :label="field.label">{{
              displayValue(record[field.key])
            }}</el-descriptions-item></el-descriptions
          >
        </div>
      </section>
      <section class="panel">
        <header class="panel-heading">登録情報</header>
        <div class="panel-body">
          <el-descriptions :column="detailColumns" border
            ><el-descriptions-item label="登録者">{{ displayValue(record.createdBy) }}</el-descriptions-item
            ><el-descriptions-item label="最終更新者">{{
              displayValue(record.updatedBy)
            }}</el-descriptions-item></el-descriptions
          >
        </div>
      </section>
      <div v-if="fromRegistration && canWrite" class="detail-registration-next">
        <el-button link type="primary" @click="router.push('/registration?type=packing')">続けて登録</el-button>
      </div>
    </template>
    <DetailPageActions
      ><el-button v-if="failure" @click="load">再試行</el-button
      ><RecordActions
        v-if="record && canWrite"
        kind="registration"
        :can-edit="canWrite"
        :id="record.id"
        :version="record.version"
    /></DetailPageActions>
    <PageBottomBar
      ><template #back
        ><BackButton
          label="一覧に戻る"
          @click="router.push(fromRegistration ? '/exports?type=packing' : listTarget())" /></template
    ></PageBottomBar>
  </div>
</template>
<style scoped></style>
