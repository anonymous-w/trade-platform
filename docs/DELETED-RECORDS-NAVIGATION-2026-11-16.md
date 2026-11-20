# 统一删除记录管理入口

已实现并更新原验收环境。保留四个主导航入口，不在「データ登録」增设删除管理，也不改变详情页的逐条确认删除和可恢复机制。

## 界面和行为

- 「輸出管理一覧」与「5年間監視記載」均在搜索区域上方右侧显示相同的「削除済みデータ」按钮，带简洁图标和边框，管理员可见。
- 从出口列表进入时默认展示 Packing、Invoice、手工登记的删除记录；从五年监视进入时默认展示监视删除记录。
- 共用管理页增加「データ区分」下拉选项：全部、全部出口数据、Packing、Invoice、手工登记、五年监视。筛选在后端执行，包含总数和分页，不仅过滤当前页。
- 支持合同编号、设备/商品名搜索。分类、已提交关键词和页码保存在 URL，刷新保留；翻页不提交尚未搜索的草稿关键词。切换分类重置到第一页。
- 返回入口列表保留其既有查询；刷新监视删除页后，面包屑和侧栏仍指向监视模块。直接打开没有 scope 的共用删除页仍默认显示所有删除记录。
- 恢复后更新当前结果；末页最后一条恢复后自动切到有效末页。空分类和关键词无匹配分别给出准确空结果提示。
- 删除时间按日本时区显示；表格可横向滚动，操作列固定右侧，分页靠右，窄屏筛选单列。
- 详情页的「変更履歴」继续用于查看操作历史；本页的「復元」用于恢复被删除的数据。原始 Excel、来源和历史不被清除。

## API / 数据库

`GET /api/business-records/deleted` 增加可选 `type`：`all`（原默认）、`exports`、`source`、`invoice-source`、`registration`、`deadline`。参数白名单校验，列表与总数使用相同条件。原管理员权限保留。

路由路径仍为 `/exports/deleted`，入口增加 `scope=exports` 或 `scope=monitor`；筛选时增加 `type`、`keyword`、`page` 查询参数。数据库结构、迁移历史、认证和原始数据保留策略不变。

## 修改文件

- `frontend/src/components/DeletedRecordsLink.vue`：共用右侧入口（新增）。
- `frontend/src/components/DeadlineSearch.vue`、`frontend/src/views/ExportList.vue`：统一入口位置和文案。
- `frontend/src/views/DeletedRecords.vue`：类型筛选、搜索和分页状态、日期展示、恢复刷新与窄屏布局。
- `frontend/src/components/RecordActions.vue`：删除后进入当前模块的回收列表。
- `frontend/src/composables/pageNavigation.ts`：刷新时保留来源模块导航。
- `backend/src/main/java/jp/co/tradeplatform/export/BusinessRecordController.java`：服务端类型筛选和参数校验。
- `frontend/tests/deleted-navigation.spec.ts`、`frontend/tests/record-maintenance.spec.ts`：入口、筛选、恢复、权限、空提示和布局回归。
- `tests/integration/deleted_navigation_api.py`、`deleted_navigation_browser.mjs`、`deploy_deleted_navigation.py`：真实隔离 API / 浏览器验证、受控更新。

## 验证与更新

- 前端构建和后端构建/单元测试通过。
- 75 项前端回归通过。
- 使用隔离测试库的真实四类记录验证六种服务端分类、搜索、分页、无效参数及普通用户权限；测试删除的记录均恢复。
- 真实浏览器验证两个入口、默认分类、类型切换、实际恢复、刷新与返回、320/390/768/1440 宽度及登录退出。
- 备份验收数据库与附件，校验数据库备份摘要和目录，更新前后记录数量和来源/账号摘要一致。不执行清理、导入或数据库迁移，公网隧道与文件卷保留。
- 公网检查只读验证入口、分类切换、搜索空提示、返回和窄屏，不提交业务写操作。

私有证据目录由 `backups/current-deleted-navigation.txt` 指向，包括 API、隔离浏览器、公网报告、截图和 `deployment/manifest.json`；备份含业务数据，不应公开。
