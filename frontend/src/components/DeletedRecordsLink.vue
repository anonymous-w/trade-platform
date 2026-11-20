<script setup lang="ts">
import {useRouter} from 'vue-router'
import {user} from '../api/http'
const props=defineProps<{scope:'exports'|'monitor'}>(),router=useRouter()
</script>
<template><div class="list-management-toolbar"><div class="list-management-leading"><slot/></div><el-button v-if="user?.roles.includes('ROLE_ADMIN')" class="deleted-records-link" @click="router.push({path:'/exports/deleted',query:{scope:props.scope}})"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 5h14M8 2.5h4l1 2.5H7l1-2.5ZM5 5l.7 12h8.6L15 5M8 8v6M12 8v6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span>削除済みデータ</span></el-button></div></template>
<style scoped>.list-management-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;min-height:36px}.list-management-leading{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}.deleted-records-link{margin-left:auto;flex-shrink:0;min-height:36px;border-radius:8px;color:var(--app-secondary);font-family:var(--app-font)}.deleted-records-link svg{width:16px;height:16px;margin-right:7px}.list-management-toolbar:has(.list-management-leading:empty):not(:has(.deleted-records-link)){display:none}@media(max-width:640px){.list-management-toolbar{flex-wrap:wrap;gap:10px}.deleted-records-link{font-size:.8125rem}}</style>
