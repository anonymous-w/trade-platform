# 紧凑确认弹窗

问题根因：公共 `.el-message-box` 样式把 Element Plus 默认约 420px 的 `max-width` 覆盖成了 `100vw - 32px`；组件本身 `width:100%`，因而在大显示器上拉成横条。

修改：

- `frontend/src/style.css`：最大宽度同时受组件宽度变量和屏幕边距约束，恢复普通确认框的宽度上限。
- `frontend/src/theme.css`：删除/恢复/永久清理确认使用约 460px 的居中卡片，统一标题、正文、按钮和留白；窄屏保留 16px 边距，长内容可滚动，按钮保持可见。
- `frontend/src/components/RecordActions.vue`：使用安全 Vue 文本节点分行展示合同、设备/商品及必要来源，提示缩短为「削除後も復元できます。」等。保留实际来源信息，不截断后丢失记录标识。
- `frontend/src/views/DeletedRecords.vue`：批量清理的两步确认沿用相同紧凑样式；不增加文字输入。
- `frontend/tests/record-maintenance.spec.ts`：新增宽度、居中、长内容与窄屏验证；相关真实浏览器和仅前端部署脚本位于 `tests/integration/compact_confirmation_browser.mjs`、`deploy_compact_confirmation.py`。

验证：构建和 91 项前端回归通过。真实隔离页面和公网检查覆盖 320/390/768/1440/1920/3840 像素宽度；均为打开弹窗后取消，无业务写请求。隔离截图已检查视觉布局。部署只替换前端，原数据库、后端会话和公网隧道保持不变，确认/取消及删除/恢复接口未修改。

私有证据目录由 `backups/current-compact-confirmation.txt` 指向，含卡片截图、各尺寸几何检查及部署 manifest。
