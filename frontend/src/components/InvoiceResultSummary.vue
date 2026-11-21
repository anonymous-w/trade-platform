<script setup lang="ts">
import { currencyLabel } from '../exportResultFields';
import { formatAmount } from '../api/display';
import { ElMessage } from 'element-plus';
import { copyText } from '../clipboard';
export interface InvoiceSummary {
  contractNo: string | null;
  currencyCode: string | null;
  amount: string | null;
  rowCount: number;
  missingAmountCount: number;
}
defineProps<{ rows: InvoiceSummary[] }>();
async function copy(contract: string) {
  if (await copyText(contract)) ElMessage.success({ message: `${contract} をコピーしました`, grouping: true });
  else ElMessage.error('コピーできませんでした');
}
</script>
<template>
  <section v-if="rows.length" class="invoice-result-summary" aria-label="検索結果の金額合計">
    <h2>検索結果の金額合計</h2>
    <div class="invoice-summary-list">
      <div v-for="row in rows" :key="JSON.stringify([row.contractNo, row.currencyCode])" class="invoice-summary-item">
        <button
          v-if="row.contractNo"
          type="button"
          class="invoice-summary-contract invoice-summary-copy"
          :aria-label="`契約番号 ${row.contractNo} をコピー`"
          @click="copy(row.contractNo)"
        >
          {{ row.contractNo
          }}<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <rect x="7" y="7" width="9" height="10" rx="1.5" stroke="currentColor" stroke-width="1.4" />
            <path
              d="M13 4.5V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h.5"
              stroke="currentColor"
              stroke-width="1.4"
            />
          </svg>
        </button>
        <div v-else class="invoice-summary-contract">契約番号未設定</div>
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
.invoice-summary-copy {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: -4px -6px;
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: none;
  font-family: inherit;
  line-height: inherit;
  text-align: left;
  cursor: copy;
}
.invoice-summary-copy svg {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.invoice-summary-copy:hover,
.invoice-summary-copy:focus-visible {
  background: #ffffffb3;
}
.invoice-summary-copy:hover svg,
.invoice-summary-copy:focus-visible svg {
  opacity: 0.75;
}
.invoice-summary-copy:focus-visible {
  outline: 2px solid var(--app-primary);
  outline-offset: 0;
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
