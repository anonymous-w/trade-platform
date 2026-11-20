# 三类手动登记

「データ登録」沿用单一业务入口，增加与导入页面相同的类型切换。命名为「パッキングリスト」「インボイス」「5年間監視」；新建时按类型呈现表单，编辑既有记录仍从详情按 ID 定位。

## 功能与字段

- Packing：复用原登记表单及 `t_export_registration`，保留契约/设备/型号/厂家/分解部、数量、尺寸/重量/体积/容器及港口。
- Invoice：契约编号、商品名、型号、厂家、制造年月、签约方、数量/单位、币种、单价、明细金额、契约总额。契约编号、商品名、数量、币种必填；金额精确存储，不以浮点传输，不自动用数量×单价覆盖金额，空值不改为 0。
- 五年监视：契约编号、商品名、型号、货物/役务许可编号、许可日/有效期限/设置日/报告期限/B/L 日、1–5 年原始记录、担当者、责任者及条件。契约编号和商品名必填，明确日期校验日历及期限顺序，年度文字不推断日期/状态。
- 同一契约可跨三类登记。原 Packing 同类契约重复限制保留；Invoice 按契约、商品、型号、制造年月核对重复，允许同契约不同明细；监视沿用现有许可身份键防重。重复不覆盖既有数据，错误时保留输入。
- 成功后以服务端返回 ID 进入对应详情；支持同类别「続けて登録」。编辑/返回保留登记上下文。清空恢复表单初始值（Invoice 明示 JPY/SET 默认），切换类型和离开页面保护未保存输入。

## 权限与追溯

复用 `登録・取込み` 统一权限。管理员可创建/管理所有记录；获授权普通用户可创建并修改自己记录，删除、恢复、永久删除、用户管理仍限管理员。沿用版本冲突、修正 overrides、审计、通知及回收站；修改不转移原创建者。

手动 Invoice 不伪造 Excel 文件、工作表、批次或行号；手动监视不创建虚构导入记录。详情明确显示手输入来源与登记者，原工作簿记录仍保留原批次/行号/权限。

## API 与数据迁移

- 既有 `/api/export-registrations` 保留，Packing 重复检查仅针对 Packing 同类数据，解除 Invoice/监视契约的跨类别阻断。
- 新增 `POST /api/manual-registrations/invoice` 和 `/api/manual-registrations/monitor`，请求 `{fields:{...}}`，服务端白名单验证，不接受伪造归属。继承登录、CSRF、统一授权。
- V13 `V13__typed_manual_registration.sql`：复用 `t_invoice_source_row`，允许手动行的 batch_id/source_row 为 NULL，增加 registration_by、registered_at 与来源完整性约束；Excel 行仍必须有真实批次/行号，手动行必须有登记者/时间。扩展原查询视图保留所有既有列后追加来源字段。不改写原行、原 JSON 或原文件，不新增正式发票/客户占位字段。
- 监视复用原 contract/equipment/permit/year 表，年度原文独立保存；原日期、计划、完成和状态未知时保持 NULL。监视原资料导入不能覆盖已手动登记的记录，需通过详情编辑。
- 不新增数据库表或视图数量，仍为 30 张表、4 个视图。V13 仅增加两列、约束及扩展原视图。

## 主要文件

- 后端新增 `export/ManualRegistrationController.java`；调整 `RegistrationController.java`、`BusinessRecordController.java`、`config/RecordPermission.java`、`deadline/DeadlineController.java`。
- 数据库新增 V13；不修改旧迁移文件。
- 前端新增 `views/RegistrationView.vue`、`ManualRegistrationForm.vue`、`manualRegistrationFields.ts`；调整路由、详情/编辑/继续登记上下文、RecordActions、PageNavigation、pageNavigation 及来源信息展示。
- 新增 `frontend/tests/registration-types.spec.ts`；集成验证 `three_registration_types_api.py`、`three_registration_types_browser.mjs`；隔离 schema 检查更新为 13。
- 部署脚本 `deploy_three_registration_types.py`：全备份、SHA-256、隔离恢复核对后应用 V13；实际数据库不写入测试数据，不清理数据/文件或改变账号授权。

## 验证

- 原有 126 项前端回归通过；新增 4 项测试覆盖分类表单、未保存保护、校验、失败保留、服务端保存后继续登记、无权限禁用和窄屏。
- 实际 QA API：三类保存及查询、同契约跨类、同类防重、精确金额、无虚构 Excel 证据、年度原文不推断、自己编辑/他人拒绝/版本冲突、普通用户不可删除恢复、管理员回收站/恢复/永久清理、原 Excel Invoice 导入兼容均通过。
- 实际 QA 普通用户页面：三类新增、查询、Invoice/监视编辑及继续登记、归属/来源说明、无普通用户删除按钮、1920/1024/390/320 像素检查通过。临时账号已停用。
- 验收页面只读核对三种表单及布局，不保存实际记录。

报告及截图见 `backups/current-three-registration-types.txt` 指向目录。
