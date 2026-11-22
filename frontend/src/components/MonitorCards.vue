<script setup lang="ts">
import type { DeadlineRow } from '../api/types';
import { displayValue } from '../api/display';
import type { OutputSelection } from '../searchOutput';
import { daysText, deadlineLabel, deadlineTagTypes, type DeadlineStatus } from '../deadlineStatus';
import RecordCard from './RecordCard.vue';

/** Phone layout of the 5-year monitoring list: status and next recorded deadline first. */
defineProps<{ rows: DeadlineRow[]; busy: boolean; selection: OutputSelection }>();
defineEmits<{ detail: [row: DeadlineRow] }>();
</script>
<template>
  <div class="monitor-cards" v-loading="busy">
    <p v-if="!rows.length && !busy" class="cards-empty">該当するデータがありません</p>
    <RecordCard
      v-for="row in rows"
      :key="row.permit_id"
      :selected="selection.isSelected(row)"
      :label="displayValue(row.contract_no)"
      :disabled="busy"
      @toggle="selection.toggle(row)"
      @open="$emit('detail', row)"
    >
      <template #head
        ><span class="card-contract">{{ displayValue(row.contract_no) }}</span
        ><el-tag
          v-if="row.deadline_status && row.deadline_status !== 'NONE'"
          :type="deadlineTagTypes[row.deadline_status as DeadlineStatus]"
          size="small"
          >{{ deadlineLabel(row.deadline_status) }}</el-tag
        ></template
      >
      <div v-if="row.next_due_date" class="card-due">
        次の期限 <b>{{ row.next_due_date }}</b>（{{ row.next_due_year }}年目）<span
          class="card-days"
          :class="{ overdue: (row.days_left ?? 0) < 0, soon: row.deadline_status === 'SOON' }"
          >{{ daysText(row.days_left) }}</span
        >
      </div>
      <div v-else class="card-due muted">記録上の期限なし</div>
      <div class="card-title">{{ displayValue(row.product_name) }}</div>
      <div class="card-meta">
        <span
          >型番 <b>{{ displayValue(row.model_no) }}</b></span
        >
      </div>
      <div class="card-meta">
        <span
          >輸出許可番号 <b>{{ displayValue(row.export_permit_no) }}</b></span
        ><span v-if="row.person_in_charge"
          >担当 <b>{{ row.person_in_charge }}</b></span
        >
      </div>
      <template #foot>有効期限 {{ displayValue(row.valid_until) }}</template>
    </RecordCard>
  </div>
</template>
<style scoped>
.cards-empty {
  margin: 12px 0;
  text-align: center;
  font-size: var(--text-sm);
  color: var(--app-muted);
}
.card-due {
  margin-top: 4px;
  font-size: var(--text-sm);
}
.card-due.muted {
  color: var(--app-muted);
}
.card-days {
  margin-left: 6px;
  font-weight: 600;
  color: var(--app-secondary);
}
.card-days.overdue {
  color: var(--el-color-danger);
}
.card-days.soon {
  color: var(--el-color-warning-dark-2);
}
</style>
