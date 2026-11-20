<script setup lang="ts">
import { currencyLabel } from '../exportResultFields';
import { formatAmount } from '../api/display';
export interface InvoiceSummary {
  contractNo: string | null;
  currencyCode: string | null;
  amount: string | null;
  rowCount: number;
  missingAmountCount: number;
}
defineProps<{ rows: InvoiceSummary[] }>();
</script>
<template>
  <section v-if="rows.length" class="invoice-result-summary" aria-label="検索結果の金額合計">
    <h2>検索結果の金額合計</h2>
    <div class="invoice-summary-list">
      <div v-for="row in rows" :key="JSON.stringify([row.contractNo, row.currencyCode])" class="invoice-summary-item">
        <div class="invoice-summary-contract">{{ row.contractNo || '契約番号未設定' }}</div>
        <div class="invoice-summary-value">
          <div class="invoice-summary-amount">
            {{ formatAmount(row.amount)
            }}<span v-if="row.amount !== null" class="invoice-summary-currency">{{
              row.currencyCode ? currencyLabel(row.currencyCode) : '通貨未設定'
            }}</span>
          </div>
          <span v-if="row.missingAmountCount" class="invoice-summary-warning"
            >{{ row.amount !== null ? '入力済み分 ／ ' : '' }}金額未入力 {{ row.missingAmountCount }} 件</span
          >
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.invoice-result-summary {
  margin-top: 18px;
  padding: 16px 18px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-surface);
}
.invoice-result-summary h2 {
  margin: 0 0 12px;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--app-brand);
  line-height: 1.6;
}
.invoice-summary-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: 10px 24px;
  max-height: 260px;
  overflow: auto;
}
.invoice-summary-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--app-tint);
  min-width: 0;
}
.invoice-summary-contract {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
  font-size: var(--text-sm);
  color: var(--app-brand);
}
.invoice-summary-value {
  min-width: 0;
  text-align: right;
}
.invoice-summary-amount {
  font-size: 1.0625rem;
  line-height: 1.6;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--app-text);
  overflow-wrap: anywhere;
}
.invoice-summary-currency {
  font-size: var(--text-sm);
  font-weight: 400;
  margin-left: 7px;
}
.invoice-summary-warning {
  display: block;
  font-size: 0.75rem;
  color: #935c12;
  line-height: 1.6;
}
@media (max-width: 640px) {
  .invoice-result-summary {
    padding: 14px;
  }
  .invoice-summary-item {
    padding: 10px 12px;
    gap: 10px;
    flex-wrap: wrap;
  }
  .invoice-summary-value {
    margin-left: auto;
  }
  .invoice-summary-amount {
    font-size: 1rem;
  }
}
</style>
