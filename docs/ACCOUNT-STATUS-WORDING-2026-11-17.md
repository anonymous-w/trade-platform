# 账号状态文案

用户管理表头、查询条件、编辑表单和操作历史中的「利用状態」统一改为「アカウント状態」；`enabled=true` 显示「利用可能」，`enabled=false` 显示「利用停止」。连续登录失败的临时锁定仍独立显示「一時ロック」。首页管理卡片说明相应简化。

只修改 `frontend/src/views/UserManagement.vue`、`frontend/src/adminModules.ts` 的界面文案，更新相关现有测试/验证脚本；账号状态值、角色权限、登录和后台逻辑不变，没有数据库/API 变更。

前端构建及 5 项用户管理回归通过；隔离和公网页面只读核对表头、筛选选项及编辑窗口后取消，未修改账号。部署仅更新前端，后端会话及现有数据保留。

私有截图、验证与部署记录由 `backups/current-account-status-wording.txt` 指向。
