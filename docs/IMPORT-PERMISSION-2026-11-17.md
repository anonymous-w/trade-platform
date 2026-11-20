# 可单独授予的 Excel 导入权限

管理员在「ユーザー管理」新增或编辑普通用户，勾选「登録・取込みを許可」后保存。默认不勾选；已有普通账号不自动授权。管理员始终可导入。普通角色显示为「一般ユーザー」，角色代码仍为 USER。

授权覆盖当前三种 Excel：パッキングリスト集計、インボイス集計、5年間監視データ。继续使用既有预览、服务端校验、绑定用户/文件的预览令牌、确认保存、重复检查、来源文件/行号、操作人及通知。原隐藏的旧 CSV 直接导入仍只供管理员使用，未扩大授权范围。

后续按用户要求统一授权：允许手动新增、修改自己的记录；不允许删除、恢复、永久删除或用户管理，详见 [自己数据的编辑](OWN-RECORD-EDIT-2026-11-17.md)。五年监视已有记录的 UPDATE 操作只供管理员使用，普通用户只能新建或跳过；前端不提供导入时的更新选项，服务端也拒绝伪造的 UPDATE；自己的监视记录可以从详情页编辑。Packing/Invoice 原有重复检查不变，无覆盖保存功能。

授权和撤权写入原用户管理审计，增加 auth_version，旧会话下一次 API 请求失效，需要重新登录；每次导入操作另从数据库检查实际启用状态及授权。前端隐藏操作不能代替服务端校验。

## API 与迁移

- V12 `m_user.import_allowed boolean NOT NULL DEFAULT false`，不修改原账号字段、业务记录、文件或其他权限。
- 管理员用户列表/创建/更新增加 `importAllowed` 字段；沿用版本号、事务、管理员权限及审计。
- `/api/auth/me` 增加 `permissions`，有导入权限返回 `DATA_IMPORT`，否则为空数组；`roles` 保留原结构。
- Packing、Invoice、Deadline 预览及确认接口使用独立导入权限，其余业务管理接口保持 ADMIN。

## 文件

- 后端：`config/ImportPermission.java`、`config/SecurityConfiguration.java`、`admin/UserManagementController.java`、`importdata/PackingImportController.java`、`importdata/InvoiceImportController.java`、`deadline/DeadlineController.java`。
- 数据库：`V12__optional_data_import_permission.sql`。
- 前端：`api/http.ts`、`views/UserManagement.vue`、`views/LayoutView.vue`、`components/WorkbookSourceImportPanel.vue`、`components/DeadlineImportPanel.vue`。
- 验证：`frontend/tests/system-management.spec.ts`、`tests/integration/import_permission_api.py`、`import_permission_browser.mjs`、`import_permission_public_check.mjs`；隔离版本检查更新为 V12。
- 部署：`tests/integration/deploy_import_permission.py`；完整数据库备份、SHA-256、隔离恢复核对，再执行新增迁移；不执行清理或向实际系统导入测试数据。

## 验证

- 101 项前端测试通过，包含授权默认值、编辑保存、权限提示、三类上传入口及既有导航等回归。
- 隔离 QA 实际 API：新普通用户默认拒绝；管理员授权后旧会话失效；重新登录后三类 Excel 预览不写业务表，确认保存持久化且查询可见；重复检查有效；监视 UPDATE、编辑、删除、恢复、永久删除和用户管理均拒绝；撤权失效且历史留痕。
- 实际 QA 浏览器：管理员勾选授权并保存、普通用户重新登录、三类文件预览、无监视更新选项、无管理导航且无法访问回收站。测试账号均停用。
- 验收系统只读检查：原管理员登录、授权界面、三类预览入口及退出，无实际账号授权或业务数据写入。
