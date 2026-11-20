# 用户管理与统一回收站入口

## 已实现

- 管理员左侧栏增加「システム管理」，包含「ユーザー管理」「削除済みデータ」。首页四个业务模块下方增加较小的管理卡片区域，普通用户不显示。
- 小屏保留原四项业务底部导航，管理入口由首页管理卡片提供，避免把六项挤在同一栏。
- 用户管理支持 ID/氏名/邮件搜索，按角色和利用状态筛选、分页、新建、修改资料、分配既有角色、启用/停用、密码重置及操作历史。账号 ID 创建后不可修改，没有物理删除账号功能。
- 沿用现有 `ADMIN`（管理者）和 `USER`（一般ユーザー）两种角色。后续增加可单独授予的 Excel 导入权限，普通用户默认关闭，获授权普通用户也可手动新增和修改自己数据，删除及系统管理仍限管理员，详见 [导入权限](IMPORT-PERMISSION-2026-11-17.md)。
- 统一回收站入口默认显示全部类型，复用原筛选、多选、CSV/打印、恢复、永久清理和历史。旧 `/exports/deleted?scope=...` 地址及业务页面入口继续工作。

## 安全与会话

- 所有用户管理接口由服务端 `ADMIN` 权限保护；普通用户直达页面只显示权限提示，不请求账号数据。前端隐藏入口不能代替接口校验。
- 创建/重置密码使用现有 BCrypt，创建默认普通角色且不授予导入权限；密码仅在输入和提交时使用，不返回原文或哈希，不写入操作历史、通知或应用本地存储。
- 新建/重置密码已按后续用户选择调整为至少 8 字符，包含英字、数字、记号，并保留 UTF-8 72 字节上限以避免 BCrypt 截断；已有密码不修改、不强制重设。详见 [密码规则](PASSWORD-POLICY-2026-11-17.md)。
- 新增用户管理版本号避免覆盖他人修改；角色、导入授权、启停或密码变更增加认证版本，旧会话在下一次 API 请求时失效。仅修改姓名/邮件不使会话失效。
- 原表单登录、CSRF、会话超时、退出和连续失败锁定规则保留；密码重置作为管理员恢复操作会清空该账号的失败次数和临时锁定。
- 不允许管理员停用/降权自己，保留最后有效管理员检查。所有账号变更用事务级串行锁，并在取得锁后再次核对操作者权限和会话版本，避免两个管理员并发互相停用。
- 本人重置密码成功后退出并进入登录页；其他用户重置后由本人重新登录。

## 路由、接口和数据库

- 新页面：`/admin/users`、`/admin/deleted`。旧业务路由不删除。
- 管理接口：`GET/POST /api/admin/users`、`PUT /api/admin/users/{id}`、`POST /api/admin/users/{id}/password`、`GET /api/admin/users/history`。状态/角色变更在编辑操作中完成，所有写操作均带原记录版本并受 CSRF 保护。
- V11 为 `m_user` 增加 `version`、`auth_version`（既有记录均初始化为 1），增加 `t_user_management_audit` 保存操作者、对象、时间和安全的前后字段快照。
- 不更改既有账号 ID、姓名、密码哈希、角色、启用状态和历史字段，不删除业务数据或上传文件。
- 测试业务清理方案明确保留账号管理审计，未将其列入业务删除清单；清理后会校验其摘要不变。本次部署不执行清理。

## 主要修改文件

- 后端：`admin/UserManagementController.java`（新增）、`config/AccountStateFilter.java`（新增）、`config/SecurityConfiguration.java`；新增 `admin/UserManagementValidationTest.java`。
- 迁移：`backend/src/main/resources/db/migration/V11__user_management_and_session_revisions.sql`。
- 前端：新增 `frontend/src/views/UserManagement.vue`、`adminModules.ts`；调整 `LayoutView.vue`、`HomeView.vue`、`BusinessIcon.vue`、`DeletedRecords.vue`、`router/index.ts`、`composables/pageNavigation.ts`。
- 验证：新增 `frontend/tests/system-management.spec.ts`、`tests/integration/system_management_api.py`、`system_management_browser.mjs`、`system_management_public_check.mjs`、`deploy_system_management.py`；更新隔离版本/业务清理校验。
- 清理说明和脚本：`docs/BUSINESS-DATA-CLEANUP.md`、`scripts/cleanup/preview.sql`、`execute-test-only.sql`。

## 验证与更新

- 前后端构建、后端单元测试和 96 项前端回归通过。
- 隔离真实 API 验证创建、资料更新、角色分配、停用/启用、密码重置、旧密码拒绝、会话失效、资料更新保留会话、过期版本拒绝、普通用户/CSRF 拒绝、自己降权/停用拒绝、并发管理员保护。旧业务数据摘要不变，审计不含密码/哈希。
- 真实隔离页面完成新建、角色/状态修改、密码重置、本人重置后退出及重新登录、操作历史查看，以及只读用户拒绝。测试账号最后停用，未在实际库创建测试账号。
- 320/390/768/1024/1920 宽度检查通过；已检查首页和用户管理截图，并收紧桌面列宽。
- 发布前完整备份数据库和附件，在不联网的临时数据库完整恢复核验。部署 V11 后核对旧表数量、业务来源/文件摘要及既有账号字段摘要一致，管理员账号、密码和角色保留；新账号管理审计表为空。
- 后端更新会使原内存会话失效，需重新登录；公网地址和隧道保持不变。公网验证只查询、打开后取消管理对话框，不创建、修改、停用或重置任何实际账号，不操作实际回收数据。

私有证据目录由 `backups/current-system-management.txt` 指向，含隔离 API/浏览器、公网报告、截图和 `deployment/manifest.json`、备份及隔离恢复核验。备份含业务/账号数据，不应公开。
