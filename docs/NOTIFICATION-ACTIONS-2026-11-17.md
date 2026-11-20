# 简洁的通知阅读与清理

通知内容保持可直接阅读，点击内容区标为已读，不增加单独「阅读」按钮。每条右上角提供带可访问名称的删除图标，独立于内容按钮，删除未读通知不会额外触发标为已读。顶部保留「すべて既読」和新增「既読を削除」。没有未读/已读通知时对应按钮禁用。

「既読を削除」清理当前用户全部已读通知，包含较早分页；保留未读通知及其他人的通知。列表和未读数量重新与服务端同步，清理后补齐分页、显示空状态；失败保留内容并显示错误和重新读取入口。普通用户同样可管理自己的通知，管理员也不能借接口删除他人通知。

## 数据范围

仅删除 `t_notification` 中属于当前登录用户的行。与业务记录、`t_business_record_audit`、`t_user_management_audit`、原始 Excel、导入批次没有联动删除。此次部署不自动清理任何现有通知。不新增数据库迁移，不改变现有导入/修改/删除或账号权限。

## API

- 沿用 `POST /api/notifications/{id}/read` 和 `POST /api/notifications/read-all`。
- 新增 `DELETE /api/notifications/{id}`，按 `notification_id + recipient_id` 删除，非本人/不存在返回 404。
- 新增 `DELETE /api/notifications/read`，仅删除本人 `read_at IS NOT NULL` 的通知，返回 deletedCount，重复清理安全返回 0。
- 原列表及 unread-count 增加 `readCount`，让尚未加载的较早已读通知也能清理。
- 沿用登录会话、CSRF、防越权检查；没有关闭安全校验。

## 文件与验证

- 前端 `frontend/src/components/NotificationCenter.vue`：布局、删除动作、真实已读计数、加载/错误状态，丢弃操作前发出的过期轮询结果。
- 后端 `backend/src/main/java/jp/co/tradeplatform/notification/NotificationController.java`：当前用户删除及计数。
- 新增 `frontend/tests/notifications.spec.ts`：点击/键盘标已读、图标独立删除、跨页清已读保留未读、全部已读、空状态、失败保留及窄屏布局；与已有导航回归合计 15 项通过。
- `tests/integration/notification_actions_api.py`：固定隔离 QA，普通用户操作、他人通知拒绝、CSRF/未登录拒绝、跨页、计数及幂等；实际核对业务表和两类审计摘要保持不变。
- `notification_actions_browser.mjs`：真实 QA 普通用户完整交互；1440/390/320 像素检查。临时账号最终停用。`--public` 只读检查入口、按钮和布局，拦截所有通知写入。
- `deploy_notification_actions.py`：完整数据库备份、SHA-256、隔离恢复核对，再更新前后端；现有数据库行、账号、授权、文件及通知数量保持不变，验收隧道保留。

报告与截图位于 `backups/current-notification-actions.txt` 指向目录。
