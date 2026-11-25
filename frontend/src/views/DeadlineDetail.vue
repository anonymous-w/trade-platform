<script setup lang="ts">
import { formatDateTime } from '../dateTime';
import DetailPageActions from '../components/DetailPageActions.vue';
import { useDetailColumns } from '../composables/detailColumns';
import { ref, onMounted, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, errorMessage, download, user } from '../api/http';
import { displayValue } from '../api/display';
import { usePageNavigation } from '../composables/pageNavigation';
import RecordActions from '../components/RecordActions.vue';
import { ElMessage } from 'element-plus';
import RelatedRecords from '../components/RelatedRecords.vue';
import CollapsiblePanel from '../components/CollapsiblePanel.vue';
import { noticeText } from '../businessDetailPresentation';
import type { DeadlineDetail, DeadlineRecord, DeadlineSourceData, DeadlineYear, ImportFile } from '../api/types';
import { cleanYearText, daysText, deadlineLabel, deadlineTagTypes, yearDaysLeft, yearStatus } from '../deadlineStatus';
const detailColumns = useDetailColumns();
const route = useRoute(),
  router = useRouter(),
  { listTarget, returningToDeleted } = usePageNavigation();
const data = ref<DeadlineDetail | null>(null),
  busy = ref(false),
  error = ref('');
const fromRegistration = computed(() => route.query.from === 'registration');
// Reminder status of one yearly record from its recorded dates and the server's business date.
// Year rows only exist once the detail has loaded.
const statusOf = (row: DeadlineYear) =>
  yearStatus(row.source_due_date, row.manual_completed_date || row.source_completed_date, data.value!.today);
const record = computed((): Partial<DeadlineRecord> => data.value?.record ?? {}),
  source = computed((): DeadlineSourceData => record.value.source_data ?? {}),
  // Source notices say what to check, without the spreadsheet row.
  warnings = computed(() => [
    ...new Set(
      (Array.isArray(source.value.warnings) ? source.value.warnings : [])
        .filter((w: unknown): w is string => typeof w === 'string')
        .map(noticeText)
        .filter(Boolean)
    )
  ]);
async function load() {
  busy.value = true;
  error.value = '';
  try {
    data.value = await api<DeadlineDetail>('/deadlines/' + route.params.id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function file(a: ImportFile) {
  try {
    await download('/imports/deadlines/' + a.import_id + '/file', a.file_name);
  } catch (e) {
    ElMessage.error(errorMessage(e));
  }
}
onMounted(load);
</script>
<template>
  <div class="deadline-detail" v-loading="busy">
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <template v-if="data"
      ><el-alert
        v-if="record.deleted_at"
        title="削除済みのデータです。復元すると一覧に再表示されます。"
        type="warning"
        :closable="false"
      />
      <section class="panel">
        <header class="panel-heading">基本情報・関連輸出情報</header>
        <div class="panel-body">
          <el-descriptions :column="detailColumns" border>
            <el-descriptions-item label="契約番号">{{
              displayValue(record.contract_no)
            }}</el-descriptions-item><el-descriptions-item label="商品名">{{
              displayValue(record.product_name)
            }}</el-descriptions-item>
            <el-descriptions-item label="型番">{{
              displayValue(record.model_no)
            }}</el-descriptions-item><el-descriptions-item label="輸出許可番号">{{
              displayValue(record.export_permit_no)
            }}</el-descriptions-item>
            <el-descriptions-item label="役務許可番号">{{
              displayValue(record.service_permit_no)
            }}</el-descriptions-item><el-descriptions-item label="経済産業省輸出許可日">{{
              displayValue(record.permit_date)
            }}</el-descriptions-item>
            <el-descriptions-item label="有効期限">{{
              displayValue(record.valid_until)
            }}</el-descriptions-item><el-descriptions-item label="担当者">{{
              displayValue(record.person_in_charge)
            }}</el-descriptions-item
            ><el-descriptions-item label="責任者">{{ displayValue(record.responsible_person) }}</el-descriptions-item>
          </el-descriptions>
        </div>
      </section>
      <section class="panel">
        <header class="panel-heading">期限管理</header>
        <div class="panel-body">
          <el-descriptions :column="detailColumns" border>
            <el-descriptions-item label="貨物輸入後設置日（原票の予定日）">{{
              displayValue(record.installation_date)
            }}</el-descriptions-item><el-descriptions-item label="設置完了報告提出期限">{{
              displayValue(record.report_due_date)
            }}</el-descriptions-item
            ><el-descriptions-item label="貨物B/L日付">{{ displayValue(record.bl_date) }}</el-descriptions-item>
          </el-descriptions>
        </div>
      </section>
      <section class="panel">
        <header class="panel-heading">五年監視記録</header>
        <div class="panel-body">
          <el-table :data="data.years || []" border empty-text="監視記録がありません">
            <el-table-column label="年度" width="85"
              ><template #default="s">{{ s.row.year_no }}年目</template></el-table-column
            >
            <el-table-column label="期限日" min-width="140"
              ><template #default="s"
                >{{ displayValue(s.row.source_due_date)
                }}<span v-if="s.row.due_edited" class="edited-mark">画面で修正</span></template
              ></el-table-column
            >
            <el-table-column label="予定日" min-width="140"
              ><template #default="s"
                >{{ displayValue(s.row.manual_planned_date || s.row.source_planned_date)
                }}<span v-if="s.row.planned_edited" class="edited-mark">画面で修正</span></template
              ></el-table-column
            >
            <el-table-column label="完了日" min-width="140"
              ><template #default="s"
                >{{ displayValue(s.row.manual_completed_date || s.row.source_completed_date)
                }}<span v-if="s.row.completed_edited" class="edited-mark">画面で修正</span></template
              ></el-table-column
            >
            <el-table-column label="状態" min-width="130"
              ><template #default="s"
                ><el-tag v-if="statusOf(s.row) !== 'NONE'" :type="deadlineTagTypes[statusOf(s.row)]" size="small">{{
                  deadlineLabel(statusOf(s.row))
                }}</el-tag
                ><span v-else>—</span>
                <div v-if="['OVERDUE', 'SOON'].includes(statusOf(s.row))" class="year-days">
                  {{ daysText(yearDaysLeft(s.row.source_due_date, data.today)) }}
                </div>
                <div v-if="s.row.manual_status" class="year-days">手動状態：{{ s.row.manual_status }}</div></template
              ></el-table-column
            >
            <el-table-column label="記録・補足" min-width="240"
              ><template #default="s"
                ><div class="preserve">{{ displayValue(cleanYearText(s.row.source_text)) }}</div>
                <div v-if="s.row.manual_notes" class="preserve">{{ s.row.manual_notes }}</div></template
              ></el-table-column
            >
          </el-table>
        </div>
      </section>
      <section class="panel">
        <header class="panel-heading">条件内容</header>
        <div class="panel-body preserve">{{ displayValue(record.conditions_text) }}</div>
      </section>
      <RelatedRecords
        v-if="!record.deleted_at"
        :contract="record.contract_no"
        kind="deadline"
        :id="String(route.params.id)"
      />
      <CollapsiblePanel title="資料・登録情報">
        <el-alert
          v-for="(w, i) in warnings"
          :key="i"
          :title="w"
          type="warning"
          :closable="false"
          class="source-warning"
        />
        <el-descriptions v-if="source.registrationMethod === 'MANUAL'" :column="1" border
          ><el-descriptions-item label="登録方法">手入力</el-descriptions-item
          ><el-descriptions-item label="登録者">{{ record.created_by }}</el-descriptions-item></el-descriptions
        >
        <div v-for="a in data.attachments || []" :key="a.import_id" class="actions source-attachment">
          <el-button link type="primary" @click="file(a)">{{ a.file_name }} をダウンロード</el-button
          ><span>{{ formatDateTime(a.created_at) }}</span>
        </div>
      </CollapsiblePanel>
      <div
        v-if="fromRegistration && (user?.roles.includes('ROLE_ADMIN') || data.canEdit)"
        class="detail-registration-next"
      >
        <el-button link type="primary" @click="router.push('/registration?type=monitor')">続けて登録</el-button>
      </div>
    </template>
    <DetailPageActions
      ><el-button v-if="error" @click="load">再試行</el-button
      ><RecordActions
        v-if="data && (user?.roles.includes('ROLE_ADMIN') || data.canEdit === true)"
        kind="deadline"
        :can-edit="data.canEdit"
        :id="String(route.params.id)"
        :version="record.version"
        :deleted="!!record.deleted_at"
        @changed="load"
      /><el-button :disabled="busy" @click="router.push(fromRegistration ? '/monitor' : listTarget())">{{
        returningToDeleted ? '削除済みデータに戻る' : '一覧に戻る'
      }}</el-button></DetailPageActions
    >
  </div>
</template>
<style scoped>
.edited-mark {
  display: block;
  font-size: var(--text-xs);
  color: var(--app-primary);
}
.year-days {
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--app-secondary);
}
.deadline-detail {
  min-width: 0;
}
.preserve {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.source-warning {
  margin-bottom: 8px;
}
.source-attachment {
  align-items: center;
  margin-bottom: 12px;
  overflow-wrap: anywhere;
}
.source-attachment .el-button {
  white-space: normal;
  text-align: left;
  height: auto;
  line-height: 1.8;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.source-attachment span {
  font-size: var(--text-sm);
  color: var(--app-secondary);
}
.deadline-detail :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.deadline-detail :deep(.el-descriptions__cell) {
  overflow-wrap: anywhere;
}
.deadline-detail :deep(.el-descriptions__label) {
  width: 12rem;
}
@media (max-width: 640px) {
  .deadline-detail :deep(.el-descriptions__label) {
    width: 42%;
  }
  .deadline-detail :deep(.el-descriptions__cell) {
    padding: 8px !important;
  }
}
</style>
