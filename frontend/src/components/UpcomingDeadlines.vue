<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, errorMessage } from '../api/http';
import { displayValue } from '../api/display';
import { daysText, deadlineLabel, deadlineTagTypes, SOON_DAYS, type DeadlineStatus } from '../deadlineStatus';

/** Home page: open yearly monitoring records that are overdue or due within 30 days (recorded dates only). */
type Item = {
  permit_id: number;
  contract_no: string | null;
  product_name: string | null;
  export_permit_no: string | null;
  year_no: number;
  due_date: string;
  days_left: number;
  deadline_status: DeadlineStatus;
};
const items = ref<Item[]>([]),
  overdue = ref(0),
  soon = ref(0),
  busy = ref(true),
  failure = ref('');
onMounted(async () => {
  try {
    const data = await api<{ rows: Item[]; overdue: number; soon: number }>('/deadlines/upcoming?limit=5');
    items.value = data.rows;
    overdue.value = data.overdue;
    soon.value = data.soon;
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
});
</script>
<template>
  <section class="upcoming-deadlines" aria-labelledby="upcoming-deadlines-title" v-loading="busy">
    <div class="upcoming-head">
      <h2 id="upcoming-deadlines-title">近日期限<small>5年間監視・記録上の期限</small></h2>
      <div class="upcoming-counts">
        <router-link
          :to="{ path: '/monitor', query: { status: 'OVERDUE' } }"
          class="upcoming-count"
          :class="{ alert: overdue > 0 }"
          >期限超過 <strong>{{ overdue }}</strong> 件</router-link
        >
        <router-link
          :to="{ path: '/monitor', query: { status: 'SOON' } }"
          class="upcoming-count"
          :class="{ warn: soon > 0 }"
          >{{ SOON_DAYS }}日以内 <strong>{{ soon }}</strong> 件</router-link
        >
      </div>
    </div>
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <p v-else-if="!busy && !items.length" class="upcoming-empty">期限超過・{{ SOON_DAYS }}日以内の記録はありません。</p>
    <ul v-else class="upcoming-list">
      <li v-for="item in items" :key="item.permit_id + ':' + item.year_no">
        <router-link :to="'/monitor/' + item.permit_id" class="upcoming-item">
          <el-tag :type="deadlineTagTypes[item.deadline_status]" size="small" class="upcoming-tag">{{
            deadlineLabel(item.deadline_status)
          }}</el-tag>
          <span class="upcoming-main">
            <span class="upcoming-title"
              >{{ displayValue(item.contract_no)
              }}<span class="upcoming-product">{{ displayValue(item.product_name) }}</span></span
            >
            <span class="upcoming-meta">{{ item.year_no }}年目の期限 {{ item.due_date }}</span>
          </span>
          <span class="upcoming-days" :class="{ overdue: item.days_left < 0 }">{{ daysText(item.days_left) }}</span>
        </router-link>
      </li>
    </ul>
  </section>
</template>
<style scoped>
.upcoming-deadlines {
  margin-bottom: 1.5rem;
  padding: 1.125rem 1.5rem 1rem;
  border: 1px solid var(--app-border);
  border-radius: 13px;
  background: var(--app-surface);
}
.upcoming-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-bottom: 0.75rem;
}
.upcoming-head h2 {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--app-brand);
}
.upcoming-head h2 small {
  margin-left: 10px;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--app-muted);
}
.upcoming-counts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.upcoming-count {
  padding: 3px 10px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  font-size: var(--text-xs);
  color: var(--app-secondary);
  text-decoration: none;
  white-space: nowrap;
}
.upcoming-count strong {
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.upcoming-count.alert {
  border-color: var(--el-color-danger-light-5);
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}
.upcoming-count.warn {
  border-color: var(--el-color-warning-light-5);
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning-dark-2);
}
.upcoming-empty {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--app-muted);
}
.upcoming-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.upcoming-list li + li {
  border-top: 1px solid var(--app-divider);
}
.upcoming-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 4px;
  color: inherit;
  text-decoration: none;
  border-radius: 6px;
}
.upcoming-item:hover {
  background: var(--app-tint);
}
.upcoming-tag {
  flex-shrink: 0;
  min-width: 68px;
  justify-content: center;
}
.upcoming-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.upcoming-title {
  font-size: var(--text-sm);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upcoming-product {
  margin-left: 10px;
  font-weight: 400;
  color: var(--app-secondary);
}
.upcoming-meta {
  font-size: var(--text-xs);
  color: var(--app-muted);
}
.upcoming-days {
  flex-shrink: 0;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color: var(--app-secondary);
}
.upcoming-days.overdue {
  color: var(--el-color-danger);
  font-weight: 600;
}
@media (max-width: 640px) {
  .upcoming-deadlines {
    padding: 1rem;
  }
  .upcoming-head h2 small {
    display: block;
    margin: 2px 0 0;
  }
  .upcoming-item {
    gap: 8px;
  }
  .upcoming-product {
    display: none;
  }
}
</style>
