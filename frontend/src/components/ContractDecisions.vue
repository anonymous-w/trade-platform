<script setup lang="ts">
// Per-contract choice for a packing / invoice workbook: identical contracts are skipped, new ones
// added; a contract whose saved rows differ, or that has records entered by hand, needs a choice
// (replace = corrected version, add = only the rows not saved yet, skip). Adding is preselected when
// the file only adds rows.
import { computed } from 'vue';
import WorkbookSourceRows from './WorkbookSourceRows.vue';
import type { ContractAction, ContractPlan } from '../api/types';
const props = defineProps<{
  kind: 'packing' | 'invoice';
  contracts: ContractPlan[];
  modelValue: Record<string, ContractAction | undefined>;
  disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [Record<string, ContractAction | undefined>] }>();
const changed = computed(() =>
  props.contracts.filter(c => ['CHANGED', 'EDITED', 'MANUAL'].includes(c.status) || !c.defaultAction)
);
const added = computed(() => props.contracts.filter(c => c.status === 'NEW' && c.defaultAction));
const same = computed(() => props.contracts.filter(c => c.status === 'SAME'));
const undecided = computed(() => changed.value.filter(c => !props.modelValue[c.contractNo]).length);
const statusLabel: Record<string, string> = {
  CHANGED: '内容に変更あり',
  EDITED: '変更あり・画面で修正済み',
  MANUAL: '新規・手入力の記録あり'
};
function label(c: ContractPlan) {
  if (c.status !== 'NEW') return statusLabel[c.status];
  return c.nearContracts?.length ? '新規・表記の近い契約番号あり' : '新規・完全削除した明細あり';
}
function nearText(c: ContractPlan, kind: string) {
  return (c.nearContracts || [])
    .filter(n => n.kind === kind)
    .map(n => `「${n.contractNo}」${n.records} ${kind === 'MANUAL' ? '件' : '行'}`)
    .join('、');
}
const manualColumns = computed(() =>
  props.kind === 'packing'
    ? [
        ['equipmentName', '設備名称'],
        ['modelNo', '型番'],
        ['partName', '分解部名称'],
        ['quantity', '数量']
      ]
    : [
        ['goods', '商品名'],
        ['modelNo', '型番'],
        ['quantity', '数量'],
        ['unitPrice', '単価'],
        ['total', '明細金額']
      ]
);
function set(contract: string, action: ContractAction | undefined) {
  emit('update:modelValue', { ...props.modelValue, [contract]: action });
}
function setAll(action: ContractAction) {
  const next = { ...props.modelValue };
  for (const c of changed.value)
    if ((action !== 'REPLACE' || c.canReplace) && (action !== 'ADD' || c.canAdd)) next[c.contractNo] = action;
  emit('update:modelValue', next);
}
const replaceBlocked = computed(() => changed.value.filter(c => !c.canReplace).length);
function savedText(c: ContractPlan) {
  if (!c.savedRows) return '—';
  return `${c.savedRows} 行（取込管理番号 ${c.savedBatches.join('・')}）`;
}
</script>
<template>
  <section class="contract-decisions" aria-label="契約ごとの取込方法">
    <h3>契約ごとの取込方法</h3>
    <ul class="decision-counts">
      <li>
        新規 <strong>{{ added.length }}</strong> 件（追加）
      </li>
      <li>
        登録済みと同じ <strong>{{ same.length }}</strong> 件（スキップ）
      </li>
      <li :class="{ attention: changed.length }">
        内容に変更あり・手入力あり <strong>{{ changed.length }}</strong> 件
      </li>
    </ul>
    <template v-if="changed.length">
      <el-alert
        :title="
          undecided
            ? `取込方法が未選択の契約が ${undecided} 件あります。選択してください。`
            : '全ての契約の取込方法が選択されています。'
        "
        :type="undecided ? 'warning' : 'success'"
        show-icon
        :closable="false"
      >
        <p class="decision-help">
          追加：今回の資料にだけある行（「新」）を、登録済みの明細に加えて保存します。登録済みと同じ行は二重に保存しません。登録済みの行がなくならない契約は「追加」を選択済みです。<br />
          置換：登録済みの明細を今回の内容に置き換えます（修正版の資料）。旧明細は取込み履歴に残り、検索・集計には表示されません。手入力の記録しかない契約では、手入力の記録を削除（復元可能）して今回の明細を保存します。<br />
          スキップ：この契約は今回保存しません。
        </p>
        <p v-if="replaceBlocked" class="decision-help">
          他の利用者が取り込み・手入力した記録、または画面で修正・削除された明細を含む契約
          {{ replaceBlocked }} 件は、管理者だけが置換できます。
        </p>
      </el-alert>
      <div class="decision-bulk">
        <span>変更ありの契約を一括で：</span
        ><el-button size="small" :disabled="disabled" @click="setAll('REPLACE')">置換</el-button
        ><el-button size="small" :disabled="disabled" @click="setAll('ADD')">追加</el-button
        ><el-button size="small" :disabled="disabled" @click="setAll('SKIP')">スキップ</el-button>
      </div>
      <el-table :data="changed" border row-key="contractNo" class="decision-table"
        ><el-table-column type="expand"
          ><template #default="{ row }"
            ><div class="decision-detail">
              <p v-if="nearText(row, 'MANUAL')" class="edited-note">
                契約番号の表記が近い手入力の記録があります：{{
                  nearText(row, 'MANUAL')
                }}。同じ契約なら、手入力の記録の契約番号を「{{
                  row.contractNo
                }}」に直してから再度プレビューしてください（手入力の記録と照合され、置換を選べます）。別の契約なら「追加」を選んでください。
              </p>
              <p v-if="nearText(row, 'IMPORTED')" class="edited-note">
                契約番号の表記が近い取込済みの明細があります：{{
                  nearText(row, 'IMPORTED')
                }}。同じ契約なら、Excelの契約番号を登録済みの表記に直してから再度プレビューしてください（そのまま追加すると、同じ貨物が別の契約番号で二重に計上されます）。別の契約なら、そのまま取込方法を選んでください。
              </p>
              <p v-if="nearText(row, 'FILE')" class="edited-note">
                この資料の中に表記の近い契約番号があります：{{
                  nearText(row, 'FILE')
                }}。同じ契約なら、Excelの契約番号をそろえてから再度プレビューしてください。別の契約なら、そのまま取込方法を選んでください。
              </p>
              <p v-if="row.purgedRows" class="edited-note">
                この契約では明細
                {{ row.purgedRows }}
                行を完全削除しています。今回の資料に同じ行があると、「追加」で元に戻ります。完全削除した行が含まれていないか確認してから選択してください。
              </p>
              <p v-if="row.editedRows || row.deletedRows" class="edited-note">
                登録済みの明細のうち {{ row.editedRows }} 行が画面で修正、{{ row.deletedRows }}
                行が削除されています。置換すると、その修正内容も含めて検索・集計に表示されなくなります（変更履歴は残ります）。
              </p>
              <template v-if="row.manualRows"
                ><p v-if="row.status === 'MANUAL'" class="edited-note">
                  この契約には手入力の記録が
                  {{ row.manualRows }}
                  件あります。今回の資料と同じ内容なら「置換」を選んでください（手入力の記録は削除済みになり、削除済みデータから復元できます。取込みを取り消すと元に戻ります）。「追加」では両方が残ります。
                </p>
                <p v-else>手入力の記録 {{ row.manualRows }} 件は置換の対象外で、そのまま残ります。</p>
                <h4>手入力の記録（{{ row.manualRows }} 件）</h4>
                <el-table :data="row.manualRecords || []" border size="small" class="manual-records"
                  ><el-table-column
                    v-for="[key, label] in manualColumns"
                    :key="key"
                    :prop="key"
                    :label="label"
                    min-width="120" /></el-table
              ></template>
              <h4>今回の資料にだけある行（{{ row.addedCount }} 行）</h4>
              <WorkbookSourceRows :kind="kind" :rows="row.addedRows || []" />
              <template v-if="row.status !== 'MANUAL'"
                ><h4>置換すると表示されなくなる登録済みの行（{{ row.removedCount }} 行）</h4>
                <WorkbookSourceRows :kind="kind" :rows="row.removedRows || []"
              /></template>
              <p v-if="row.addedCount > 50 || row.removedCount > 50" class="decision-help">
                先頭 50 行のみ表示しています。
              </p>
            </div></template
          ></el-table-column
        ><el-table-column prop="contractNo" label="契約番号" min-width="150" /><el-table-column
          label="判定"
          min-width="170"
          ><template #default="{ row }"
            ><el-tag :type="row.status === 'CHANGED' ? 'warning' : 'danger'" disable-transitions>{{
              label(row)
            }}</el-tag></template
          ></el-table-column
        ><el-table-column label="登録済み" min-width="190"
          ><template #default="{ row }">{{
            row.status === 'MANUAL' ? `手入力 ${row.manualRows} 件` : savedText(row)
          }}</template></el-table-column
        ><el-table-column label="今回の資料" min-width="160"
          ><template #default="{ row }"
            >{{ row.fileRows }} 行（同じ {{ row.unchangedRows }}・新 {{ row.addedCount }}・なくなる
            {{ row.removedCount }}）</template
          ></el-table-column
        ><el-table-column label="取込方法" width="170"
          ><template #default="{ row }"
            ><el-select
              :model-value="modelValue[row.contractNo]"
              placeholder="選択してください"
              :aria-label="`${row.contractNo} の取込方法`"
              :disabled="disabled"
              @update:model-value="(v: ContractAction) => set(row.contractNo, v)"
              ><el-option value="REPLACE" label="置換" :disabled="!row.canReplace" /><el-option
                value="ADD"
                :label="row.status === 'MANUAL' ? '追加（手入力も残す）' : '追加（新しい行だけ）'"
                :disabled="!row.canAdd" /><el-option
                value="SKIP"
                label="スキップ" /></el-select></template></el-table-column
      ></el-table>
    </template>
    <el-collapse v-if="added.length || same.length" class="decision-lists"
      ><el-collapse-item v-if="added.length" :title="`新規の契約（${added.length} 件）`" name="new"
        ><p class="contract-list">{{ added.map(c => c.contractNo).join('、') }}</p></el-collapse-item
      ><el-collapse-item v-if="same.length" :title="`登録済みと同じ契約（${same.length} 件・保存しません）`" name="same"
        ><p class="contract-list">{{ same.map(c => c.contractNo).join('、') }}</p></el-collapse-item
      ></el-collapse
    >
  </section>
</template>
<style scoped>
.contract-decisions {
  margin: 18px 0;
}
.contract-decisions h3 {
  margin: 0 0 10px;
  font-size: var(--text-md, 1rem);
}
.decision-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}
.decision-counts .attention strong {
  color: var(--el-color-warning-dark-2);
}
.decision-help {
  margin: 6px 0 0;
  line-height: 1.7;
}
.decision-bulk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 12px 0;
  font-size: var(--text-sm);
}
.decision-bulk .el-button + .el-button {
  margin-left: 0;
}
.decision-detail {
  padding: 4px 16px 12px;
}
.manual-records {
  margin-bottom: 6px;
}
.decision-detail h4 {
  margin: 14px 0 8px;
  font-size: var(--text-sm);
}
.edited-note {
  color: var(--el-color-danger);
}
.decision-lists {
  margin-top: 14px;
}
.contract-list {
  margin: 0;
  word-break: break-all;
  line-height: 1.8;
}
</style>
