<script setup lang="ts">
import DetailPageActions from '../components/DetailPageActions.vue';
import BackButton from '../components/BackButton.vue';
import PageBottomBar from '../components/PageBottomBar.vue';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, user } from '../api/http';
import { displayValue } from '../api/display';
import {
  mainGroups,
  relatedGroups,
  provenanceGroup,
  sourceNotices,
  type RecordDetail
} from '../businessDetailPresentation';
import { usePageNavigation } from '../composables/pageNavigation';
import RecordActions from '../components/RecordActions.vue';
import RelatedRecords from '../components/RelatedRecords.vue';
const props = defineProps<{ sourceKind?: string }>();
const route = useRoute(),
  router = useRouter(),
  { listTarget, returningToDeleted } = usePageNavigation();
const data = ref<RecordDetail | null>(null),
  busy = ref(false),
  failure = ref('');
const groups = computed(() => (data.value ? mainGroups(data.value) : []));
const related = computed(() => (data.value ? relatedGroups(data.value) : []));
const provenance = computed(() => (data.value ? provenanceGroup(data.value) : null));
const fromRegistration = computed(() => route.query.from === 'registration');
const notices = computed(() => (data.value ? sourceNotices(data.value) : []));
const canEdit = computed(
  () =>
    !!data.value &&
    ['source', 'invoice-source', 'registration'].includes(data.value.kind) &&
    (user.value?.roles.includes('ROLE_ADMIN') || data.value.canEdit === true)
);
async function load() {
  busy.value = true;
  failure.value = '';
  try {
    data.value = await api(
      '/business-exports/details/' +
        encodeURIComponent(props.sourceKind || String(route.params.kind)) +
        '/' +
        encodeURIComponent(String(route.params.id))
    );
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>
<template>
  <div class="business-detail" v-loading="busy">
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <template v-if="data"
      ><el-alert
        v-if="data.record.deleted_at"
        title="削除済みのデータです。復元すると一覧に再表示されます。"
        type="warning"
        :closable="false"
        style="margin-bottom: 18px"
      />
      <section class="detail-summary" aria-label="案件概要">
        <div class="summary-primary">
          <span class="summary-mark" aria-hidden="true"
            ><svg viewBox="0 0 24 24" fill="none">
              <path
                d="M7 3h7l4 4v14H5V3h2Zm7 0v5h4M8 12h7M8 16h7"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
          ></span>
          <div class="summary-heading">
            <div class="summary-labels">
              <span class="record-kind">{{ data.view === 'invoice' ? 'インボイス' : 'パッキングリスト' }}</span>
            </div>
            <h2>{{ displayValue(data.record.equipment_name) }}</h2>
          </div>
        </div>
        <dl class="summary-facts">
          <div>
            <dt>契約番号</dt>
            <dd class="contract-number">{{ displayValue(data.record.contract_no) }}</dd>
          </div>
          <div>
            <dt>型番</dt>
            <dd class="model-number">{{ displayValue(data.record.model_no) }}</dd>
          </div>
        </dl>
      </section>
      <div class="detail-grid">
        <section v-for="section in groups" :key="section.key" class="panel detail-group">
          <header class="panel-heading">
            <h2>{{ section.title }}</h2>
          </header>
          <div class="panel-body">
            <el-descriptions :column="1" border
              ><el-descriptions-item v-for="field in section.items" :key="field.key" :label="field.label"
                ><span class="business-value">{{ field.value }}</span></el-descriptions-item
              ></el-descriptions
            >
          </div>
        </section>
      </div>
      <section v-if="notices.length" class="panel detail-notices">
        <header class="panel-heading"><h2>原資料の確認事項</h2></header>
        <div class="panel-body">
          <ul>
            <li v-for="notice in notices" :key="notice">{{ notice }}</li>
          </ul>
        </div>
      </section>
      <el-collapse v-if="related.length" class="related-details"
        ><el-collapse-item title="関連する書類・補足情報" name="related"
          ><section v-for="section in related" :key="section.key" class="panel">
            <header class="panel-heading">
              <h2>{{ section.title }}</h2>
            </header>
            <div class="panel-body">
              <el-descriptions :column="1" border
                ><el-descriptions-item v-for="field in section.items" :key="field.key" :label="field.label"
                  ><span class="business-value">{{ field.value }}</span></el-descriptions-item
                ></el-descriptions
              >
            </div>
          </section></el-collapse-item
        ></el-collapse
      >
      <RelatedRecords
        v-if="data.record && !data.record.deleted_at"
        :contract="data.record.contract_no"
        :kind="data.kind"
        :id="String(route.params.id)"
      />
      <section v-if="provenance?.items.length" class="panel detail-provenance">
        <header class="panel-heading">
          <h2>{{ provenance.title }}</h2>
        </header>
        <div class="panel-body">
          <el-descriptions :column="1" border
            ><el-descriptions-item v-for="field in provenance.items" :key="field.key" :label="field.label"
              ><span class="business-value">{{ field.value }}</span></el-descriptions-item
            ></el-descriptions
          >
        </div>
      </section>
      <div v-if="fromRegistration && canEdit" class="detail-registration-next">
        <el-button link type="primary" @click="router.push('/registration?type=invoice')">続けて登録</el-button>
      </div>
    </template>
    <DetailPageActions
      ><el-button v-if="failure" @click="load">再試行</el-button
      ><RecordActions
        v-if="data && canEdit"
        :kind="data.kind"
        :can-edit="canEdit"
        :id="String(route.params.id)"
        :version="data.record.record_version"
        :deleted="!!data.record.deleted_at"
        @changed="load"
    /></DetailPageActions>
    <PageBottomBar
      ><template #back
        ><BackButton
          :label="returningToDeleted ? '削除済みデータに戻る' : '一覧に戻る'"
          @click="router.push(fromRegistration ? '/exports?type=invoice' : listTarget())" /></template
    ></PageBottomBar>
  </div>
</template>
<style scoped>
.detail-summary {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(18rem, 1fr);
  align-items: center;
  gap: 20px 28px;
  margin-bottom: 20px;
  padding: 22px 24px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: linear-gradient(110deg, #f8fbfe 0%, var(--app-surface) 48%);
  box-shadow: 0 2px 8px #203b5203;
}
.summary-primary {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.summary-mark {
  display: grid;
  place-items: center;
  width: 44px;
  height: 48px;
  flex-shrink: 0;
  border: 1px solid #dce7f0;
  border-radius: 10px;
  background: #edf3f9;
  color: var(--app-brand);
}
.summary-mark svg {
  width: 24px;
  height: 24px;
}
.summary-heading {
  min-width: 0;
}
.summary-labels {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 7px;
}
.record-kind {
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.6;
  color: var(--app-primary);
}
.summary-heading h2 {
  font-size: clamp(1.125rem, 1rem + 0.2vw, 1.375rem);
  font-weight: 600;
  line-height: 1.6;
  margin: 0;
  color: var(--app-brand);
  white-space: normal;
  overflow-wrap: anywhere;
}
.summary-facts {
  display: grid;
  grid-template-columns: minmax(7rem, 0.7fr) minmax(0, 1.3fr);
  gap: 20px;
  min-width: 0;
  margin: 0;
  padding-left: 28px;
  border-left: 1px solid var(--app-border);
}
.summary-facts > div {
  min-width: 0;
}
.summary-facts dt {
  font-size: 0.75rem;
  line-height: 1.7;
  color: var(--app-secondary);
  margin-bottom: 5px;
}
.summary-facts dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
  color: var(--app-text);
  line-height: 1.65;
}
.contract-number {
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: 0.025em;
}
.model-number {
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: normal;
}
.detail-actions {
  grid-column: 1/-1;
  justify-content: flex-end;
  gap: 8px;
  border-top: 1px solid var(--app-divider);
  padding-top: 14px;
  margin-top: -2px;
}
.detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: start;
  margin-bottom: 1.25rem;
}
.detail-group {
  margin: 0;
  min-width: 0;
}
.panel-heading h2 {
  font-size: var(--text-base);
  font-weight: 600;
  margin: 0;
}
.business-value {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.detail-notices ul {
  padding-left: 1.25rem;
  margin: 0;
  line-height: 1.9;
  color: var(--app-secondary);
}
.related-details {
  margin: 1.25rem 0;
}
.related-details :deep(.el-collapse-item__header) {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--app-brand);
  padding: 0 1rem;
}
.detail-provenance {
  margin-bottom: 1.25rem;
}
:deep(.el-descriptions__table) {
  table-layout: fixed;
}
:deep(.el-descriptions__label) {
  width: 10rem;
  overflow-wrap: anywhere;
}
:deep(.el-descriptions__content) {
  overflow-wrap: anywhere;
}
@media (max-width: 1100px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 900px) {
  .detail-summary {
    grid-template-columns: 1fr;
    gap: 18px;
    padding: 20px;
  }
  .summary-facts {
    padding: 16px 0 0;
    border-left: 0;
    border-top: 1px solid var(--app-divider);
    grid-template-columns: minmax(7rem, 0.7fr) minmax(0, 1.3fr);
  }
}
@media (max-width: 640px) {
  .detail-summary {
    padding: 16px;
    gap: 16px;
    border-radius: 10px;
  }
  .summary-primary {
    gap: 12px;
    align-items: flex-start;
  }
  .summary-mark {
    width: 36px;
    height: 40px;
    border-radius: 8px;
    margin-top: 2px;
  }
  .summary-mark svg {
    width: 21px;
    height: 21px;
  }
  .summary-labels {
    gap: 6px 8px;
    margin-bottom: 6px;
  }
  .record-kind {
    font-size: 0.75rem;
  }
  .summary-heading h2 {
    font-size: 1.0625rem;
  }
  .summary-facts {
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    gap: 16px;
  }
  .detail-actions {
    justify-content: flex-start;
  }
  .detail-group .panel-body,
  .detail-provenance .panel-body {
    padding: 0.75rem;
  }
  :deep(.el-descriptions__label) {
    width: 42%;
  }
}
</style>
