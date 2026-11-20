<script setup lang="ts">
import DetailPageActions from '../components/DetailPageActions.vue';
import { usePageNavigation } from '../composables/pageNavigation';
import { useDetailColumns } from '../composables/detailColumns';
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, errorMessage } from '../api/http';
const detailColumns = useDetailColumns(),
  { listTarget } = usePageNavigation();
const route = useRoute(),
  router = useRouter(),
  detail = ref<any>(null),
  loading = ref(true),
  failure = ref(''),
  id = String(route.params.id);
async function load() {
  loading.value = true;
  failure.value = '';
  try {
    detail.value = await api('/sales/' + id);
  } catch (e) {
    failure.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>
<template>
  <DetailPageActions><el-button @click="router.push(listTarget())">一覧に戻る</el-button></DetailPageActions>
  <div class="toolbar detail-toolbar">
    <el-button type="primary" @click="router.push('/sales/' + id + '/documents')">帳票を見る</el-button>
  </div>
  <template v-if="detail"
    ><section class="panel">
      <header class="panel-heading">基本情報</header>
      <div class="panel-body">
        <el-descriptions :column="detailColumns" border
          ><el-descriptions-item label="受注No.">{{ detail.order.order_no }}</el-descriptions-item
          ><el-descriptions-item label="取引先">{{ detail.order.customer_name }}</el-descriptions-item
          ><el-descriptions-item label="受注日">{{ detail.order.order_date }}</el-descriptions-item
          ><el-descriptions-item label="受注状態">{{ detail.order.order_status }}</el-descriptions-item
          ><el-descriptions-item label="金額"
            >{{ detail.order.total_amount }} {{ detail.order.currency_code }}</el-descriptions-item
          ><el-descriptions-item label="希望納期">{{
            detail.order.delivery_due_date || '—'
          }}</el-descriptions-item></el-descriptions
        >
      </div>
    </section>
    <section class="panel">
      <header class="panel-heading">販売明細</header>
      <div class="panel-body">
        <el-table :data="detail.items" border
          ><el-table-column prop="line_no" label="No." width="65" /><el-table-column
            prop="product_name"
            label="設備名" /><el-table-column prop="model_no" label="型番" /><el-table-column
            prop="quantity"
            label="数量" /><el-table-column prop="unit_price" label="単価" /><el-table-column
            prop="line_amount"
            label="金額"
        /></el-table>
      </div></section></template
  ><el-empty v-else-if="loading" description="読み込み中..." /><el-result
    v-else
    icon="error"
    title="詳細を読み込めません"
    :sub-title="failure"
    ><template #extra><el-button @click="load">再試行</el-button></template></el-result
  >
</template>
