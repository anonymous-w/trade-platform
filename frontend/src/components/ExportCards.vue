<script setup lang="ts">
import { inject } from 'vue';
import { outputSelectionKey } from '../searchOutput';
import { displayValue, formatAmount } from '../api/display';
import { currencyLabel, unitLabel } from '../exportResultFields';
import RecordCard from './RecordCard.vue';

/** Phone layout of the export list (invoice / packing list). Same rows, selection and detail as the tables. */
defineProps<{ rows: any[]; type: 'invoice' | 'packing'; busy: boolean }>();
defineEmits<{ detail: [row: any] }>();
const selection = inject(outputSelectionKey, undefined);
const quantity = (row: any) =>
  row.quantity == null || row.quantity === ''
    ? '—'
    : displayValue(row.quantity) + (row.quantity_unit ? ' ' + unitLabel(row.quantity_unit) : '');
const source = (row: any) =>
  row.kind === 'registration' || (row.kind === 'invoice-source' && !row.source_batch_id)
    ? '手入力'
    : row.source_row != null
      ? `Excel取込 ・ 行 ${row.source_row}`
      : 'Excel取込';
const dimensions = (row: any) =>
  [row.width_mm, row.depth_mm, row.height_mm].some(v => v != null && v !== '')
    ? [row.width_mm, row.depth_mm, row.height_mm].map(displayValue).join(' × ') + ' mm'
    : '—';
</script>
<template>
  <div class="export-cards" v-loading="busy" :class="type === 'packing' ? 'packing-cards' : 'invoice-cards'">
    <p v-if="!rows.length && !busy" class="cards-empty">該当するデータがありません</p>
    <RecordCard
      v-for="row in rows"
      :key="row.kind + ':' + row.record_id"
      :selected="!!selection?.isSelected(row)"
      :label="displayValue(row.contract_no)"
      :disabled="busy"
      @toggle="selection?.toggle(row)"
      @open="$emit('detail', row)"
    >
      <template #head
        ><span class="card-contract">{{ displayValue(row.contract_no) }}</span
        ><span class="card-aside">{{ quantity(row) }}</span></template
      >
      <div class="card-title">{{ displayValue(row.equipment_name) }}</div>
      <template v-if="type === 'invoice'">
        <div class="card-meta">
          <span
            >型番 <b>{{ displayValue(row.model_no) }}</b></span
          ><span
            >メーカー <b>{{ displayValue(row.manufacturer) }}</b></span
          >
        </div>
        <div class="card-meta">
          <span
            >製造 <b>{{ displayValue(row.manufacturing_date) }}</b></span
          ><span
            >明細金額
            <b
              >{{ formatAmount(row.line_amount)
              }}<template v-if="row.line_amount != null && row.currency_code">
                {{ currencyLabel(row.currency_code) }}</template
              ></b
            ></span
          >
        </div>
      </template>
      <template v-else>
        <div class="card-meta">
          <span
            >型番 <b>{{ displayValue(row.model_no) }}</b></span
          ><span
            >分解部 <b>{{ displayValue(row.part_name) }}</b></span
          >
        </div>
        <div class="card-meta">
          <span
            >外寸 <b>{{ dimensions(row) }}</b></span
          ><span
            >重量 <b>{{ displayValue(row.weight_kg) }} kg</b></span
          ><span
            >体積 <b>{{ displayValue(row.volume_m3) }} m³</b></span
          >
        </div>
      </template>
      <template #foot>{{ source(row) }}</template>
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
</style>
