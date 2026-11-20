# 登记、导入和自己数据的编辑

沿用唯一的 `import_allowed` / `DATA_IMPORT` 权限，不增加单独授权。管理员在用户编辑中勾选「登録・取込みを許可」；旁边说明「自分のデータを編集できます」。已经获授导入权限的普通用户自动获得手动新增及自己数据编辑功能。管理员保留所有记录的操作权限。

## 范围与归属

| 类型 | 归属依据 | 编辑入口 |
| --- | --- | --- |
| 手动登记 | `t_export_registration.created_by` | 登记详情或检索详情 → 編集 |
| Packing | 原始 `t_packing_import_batch.created_by` | 检索详情 → 編集 |
| Invoice | Excel 行按原始批次创建者；手动行按 `registration_by` | 检索详情 → 編集 |
| 五年监视 | `t_deadline_permit.created_by` | 监视详情 → 編集 |

按记录 ID 检查，契约编号、最后修改者、前端提交的归属信息都不改变所有者。管理员代为修改后所有者仍可编辑。已有资料归原始导入人；不把管理员导入的历史资料自动分给普通用户。无法确认归属的记录仅管理员可编辑。

普通用户不能修改他人数据；不能编辑已删除记录；不能删除、恢复、永久删除或管理用户。监视导入中的批量 UPDATE 仍只限管理员，普通用户通过单条详情编辑自己的监视记录，继续保留原始资料。

## 接口与实现

- 新增 `config/RecordPermission.java` 从数据库检查账号启用、原有授权和不可修改的原始归属。
- `RegistrationController` 的 POST 复用原导入权限，PUT 检查自己的记录；GET 返回 `canEdit`；新增手动编辑审计，保留版本、校验、重复检查及成功后的继续登记路径。
- `BusinessRecordController` 仅在单条编辑元数据、PUT 和记录修改历史三个方法放开到授权所有者。删除、恢复、回收站、永久删除及永久删除历史仍为 ADMIN。原始文件和 JSON 不重写，修正仍存 overrides。
- `BusinessExportController`、`DeadlineController` 详情返回服务端 `canEdit`。`RecordActions` 分离编辑和管理员删除/恢复按钮；源数据编辑表单由服务端检查具体记录归属。
- 不新增路由、数据库表或迁移，不修改原始账号授权值。

## 修改文件

- 后端：`config/RecordPermission.java`、`export/RegistrationController.java`、`export/BusinessRecordController.java`、`export/BusinessExportController.java`、`deadline/DeadlineController.java`。
- 前端：`components/RecordActions.vue`、`views/RegistrationForm.vue`、`RegistrationDetail.vue`、`BusinessRecordDetail.vue`、`DeadlineDetail.vue`、`SourceEditForm.vue`、`UserManagement.vue`、`businessDetailPresentation.ts`。
- 验证：`frontend/tests/system-management.spec.ts`、`tests/integration/own_record_edit_api.py`、`own_record_edit_browser.mjs`、`own_record_edit_public_check.mjs`。
- 部署：`tests/integration/deploy_own_record_edit.py`，完整备份与隔离恢复核对，原有账号、授权、业务行和文件摘要保持不变。

## 验证结果

- 101 项前端回归通过。
- 隔离 API 验证授权用户手动新增、重复拒绝、四类自己记录的修改/历史、伪造他人 ID 拒绝、管理员修正及契约改名不改变所有者、原 JSON 保留、删除记录编辑拒绝、撤权后创建/编辑拒绝、管理员权限保持。
- 实际并发保存同一版本：一条成功、一条 409 冲突，无静默覆盖。
- 实际 QA 页面验证普通用户手动新增、继续登记、四类详情编辑/保存/历史、无删除恢复按钮、他人详情无编辑按钮、直接打开他人手动编辑页不可输入、回收站拒绝、窄屏布局。测试账号停用；未向实际系统写入测试数据。
- 验收地址仅只读检查管理员登录、授权文案、导入和手动登记入口及退出。

后续扩展为 Packing、Invoice、五年监视三类手动登记，继续复用同一授权与自己记录编辑规则，详见 [三类登记](THREE-REGISTRATION-TYPES-2026-11-17.md)。
