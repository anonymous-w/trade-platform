<script setup lang="ts">
import { useCachedQuery } from '../composables/pageNavigation';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, errorMessage } from '../api/http';
import { ElMessage } from 'element-plus';
import { displayValue } from '../api/display';
const router = useRouter();
const rows = ref<any[]>([]),
  loading = ref(false);
async function load() {
  loading.value = true;
  try {
    rows.value = await api<any[]>('/records/monitoring');
  } catch (e) {
    ElMessage.error(errorMessage(e));
  } finally {
    loading.value = false;
  }
}
useCachedQuery(load);
</script>
<template>
  <div class="banner">
    既存輸出に紐づく監視の登録値を表示します（最新100件）。監視の対象・周期・義務を新たに判定しません。
  </div>
  <section class="panel">
    <header class="panel-heading">監視記録（参考一覧）</header>
    <div class="panel-body">
      <el-table :data="rows" v-loading="loading" stripe border>
        <el-table-column
          v-for="column in [
            { key: 'contract_no', label: '契約番号' },
            { key: 'permit_no', label: '輸出許可番号' },
            { key: 'equipment_name', label: '商品名' },
            { key: 'manufacturer', label: 'メーカー' }
          ]"
          :key="column.key"
          :label="column.label"
          min-width="180"
          ><template #default="s">{{ displayValue(s.row[column.key]) }}</template></el-table-column
        >
        <el-table-column prop="export_no" label="輸出No." min-width="160" />
        <el-table-column prop="model_no" label="型番" min-width="120" />
        <el-table-column prop="monitor_start_date" label="開始日" min-width="130" />
        <el-table-column prop="monitor_end_date" label="終了日" min-width="130" />
        <el-table-column prop="monitor_status" label="状態" min-width="135" />
        <el-table-column prop="next_check_date" label="次回予定" min-width="130" />
        <el-table-column label="操作" width="95"
          ><template #default="s">
            <el-button size="small" @click="router.push('/exports/' + s.row.export_id)">詳細</el-button>
          </template></el-table-column
        >
      </el-table>
      <el-empty v-if="!loading && !rows.length" description="データがありません" />
    </div>
  </section>
</template>
