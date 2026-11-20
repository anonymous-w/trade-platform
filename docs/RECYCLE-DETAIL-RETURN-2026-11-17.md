# 回收站详情返回与精简确认

- 完全删除的第一步确认移除逐条「类型 · 契约 · 设备」文字，只保留所选数量。最终不可恢复确认、取消及服务端删除校验保持不变。
- 从回收站打开详情时携带原回收站地址。详情返回按钮改为「削除済みデータに戻る」，面包屑同样返回原页面；保留数据类型、已提交关键词和页码，刷新详情后仍生效。
- 支持 `/admin/deleted`、`/exports/deleted?scope=exports`、`/exports/deleted?scope=monitor` 三种入口及手动、Packing、Invoice、监视四类详情。
- 返回目标仅接受指定内部回收站路径，拒绝外部网址和其他页面。不修改后端、权限或业务数据。

修改：`frontend/src/views/DeletedRecords.vue`、`BusinessRecordDetail.vue`、`DeadlineDetail.vue`、`frontend/src/composables/pageNavigation.ts`；测试更新 `bulk-purge.spec.ts`、`deleted-navigation.spec.ts`。

验证：31 项相关前端测试通过，覆盖三个入口×四种详情、刷新、按钮、面包屑、浏览器返回、筛选/页码保留、无效目标拒绝、删除确认取消及已有导航。隔离 QA 建立四类可恢复删除测试记录，经实际页面验证全部返回流程；浏览器验证拦截业务写入，仅查看并取消确认。验收环境只更新前端，核对数据库摘要、后端和隧道启动时间保持不变。

辅助脚本：`tests/integration/recycle_detail_return_fixtures.py`（仅固定隔离 QA）、`recycle_detail_return_browser.mjs`（只读）、`deploy_recycle_detail_return.py`（仅前端部署）。报告位于 `backups/current-recycle-detail-return.txt` 指向的目录。
