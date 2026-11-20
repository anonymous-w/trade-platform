# 业务菜单与四模块调整（2026-11-08，日本时间）

## 交付与访问

已更新原验收服务：<https://graduates-sara-integral-expo.trycloudflare.com/login>。
账号及密码沿用现有设置。正常登录默认进入 `/home`；从受保护页面跳转登录时，仍返回原目标。

主导航与首页共享同一份四模块配置：輸出管理一覧、データ取込み、データ登録、5年間監視記載。
首页为两列卡片，窄屏为单列；顶栏保留当前用户、通知和退出操作。

## 实施前核对与数据模型选择

- `t_export` 是正式出口主记录；客户、目的国、目的地、发货人等有不可为空的约束。
- `t_export_item` 与出口关联设备，一条出口可以有多条设备记录。
- `t_packing_list_header` 与 `t_packing_list` 保存装箱单头和包装行，并通过复合外键归属出口与设备。
- `t_invoice` 与 `t_invoice_detail` 保存发票头、明细及金额；商品主数据中的制造商可通过明确的设备外键读取。
- `t_export_container` 明确区分 PLANNED、DOCUMENTED、ACTUAL；字符串重复不是实际箱数。
- 包装 Excel 的 `t_packing_import_batch`、`t_packing_source_row` 是未确认、只读原资料，不能自动视作正式出口。
- 期限数据由 `t_deadline_contract/equipment/permit/year` 保存，原始年度字段与手工字段分离，原文件和导入日志保留。

本次简化登记表没有提供正式出口的客户、目的地、发货人信息。因此没有放松既有非空约束或虚构主数据；通过新增 `t_export_registration` 保存手工的未确定记录。
这些记录能在新的出口列表查询、查看详情并按 ID 编辑，但不写入正式发票、正式出口或实际集装箱统计。

## 路由变化

| 路由 | 行为 |
|---|---|
| `/` | 跳转 `/home`，受现有登录守卫保护 |
| `/home` | 新业务菜单 |
| `/exports` | 新统一查询，四个筛选条件及 Packing List / Invoice 切换 |
| `/exports/records` | 保留原正式出口搜索、分页、CSV 导出功能的内部子入口 |
| `/exports/sources/:id` | 包装原资料详情和原文查看，只读 |
| `/registration` | 新建手工未确定记录 |
| `/registrations/:id` | 手工记录详情，管理者可进入编辑 |
| `/registrations/:id/edit` | 按记录 ID 和版本更新 |
| `/import` | 统一导入，默认选择輸出管理データ |
| `/import?type=monitor` | 选择5年間監視データ，并保留当前解析/复核状态 |
| `/monitor`、`/monitor/:id` | 保留监视搜索与详情，扩展原字段展示 |
| `/sales`、`/sales/contracts/:id`、`/sales/:id`、`/sales/:id/documents` | 保留内部路由和预览，不再列为主导航模块 |
| `/containers`、`/exports/:id`、`/exports/:id/documents` | 保留旧查询、关联详情和文件预览 |

业务子页面提供「ホーム」面包屑。返回列表继续保留已提交条件、未提交的草稿条件、页码和滚动位置；业务保存后刷新缓存列表。

## API 与数据库变化

| 接口 | 说明与权限 |
|---|---|
| `GET /api/business-exports` | 所有已登录用户；参数 `type=packing/invoice`、`contract`、`equipment`、`model`、`manufacturer`、`page`、`size` |
| `GET /api/business-exports/sources/{id}` | 真实包装原资料、来源批次、文件名与原始单元格 |
| `GET /api/export-registrations/{id}` | 手工记录详情；数值以字符串返回，保留精度 |
| `POST /api/export-registrations` | 仅 ADMIN；服务器校验、事务保存、重复检查、成功操作通知 |
| `PUT /api/export-registrations/{id}` | 仅 ADMIN；必须携带原版本，过期返回409；更新对象由 ID 定位 |
| `GET /api/deadlines` | 保留原筛选与分页，增加责任者、条件内容和逐年的源数据字段 |
| `GET /api/records/monitoring` | 保留原接口，补充已明确关联的合同号、许可号、设备名称和制造商 |

合同号采用完全一致匹配；设备、型号、制造商使用部分匹配。`%`、`_` 按字面匹配，SQL 使用参数绑定。
Packing 查询联合正式包装、Excel 原资料和手工记录，并显示来源区分。Invoice 只读实际发票数据。
统一空值为「—」；原始单位、金额与小数不计算或换算。宽表使用横向滚动。

### V6 新增迁移

`backend/src/main/resources/db/migration/V6__manual_export_registration.sql` 只新增 `t_export_registration`：

- 表单所需的合同、设备、型号、制造商、分解部、数量、尺寸重量体积、容器记载、出发港和目的港。
- 合同号唯一、必填字段、正数及精度范围约束。
- 创建者、更新者、时间与乐观锁版本。
- 不修改 V1–V5 迁移，不改写原始资料，也不删除或迁移任何旧业务记录。

保存时检查手工记录、正式出口、发票合同、包装原资料及期限合同中的疑似重复。
编辑时排除当前 ID；同记录版本变化则阻止覆盖。并发创建同合同也只允许一个成功。
数值允许整数12位、小数6位，要求大于0；不接受指数、逗号、单位或超精度值。任意空字段保存为 NULL。

## 导入流程

- 輸出管理データ：包装汇总 `.xlsx`（10MB、10,000行）先预览、查看疑点与原文、勾选复核后保存；文件与内容摘要去重继续有效。
- 原有 UTF-8 `.csv`（2MB、300包装行）仍使用原解析器。由于没有预览接口，执行前必须确认；保留全文件校验与事务回滚。
- CSV 确认说明明确告知旧格式的 DRAFT 语义、地址等要确认的暂存值及发票金额0，避免被误作已核实数据。没有改变旧 CSV 的数据含义。
- 5年間監視データ：期限管理表 `.xlsx/.xls`（10MB）保留预览、逐行新增/更新/跳过、重复核对、原文件下载和日志查询。
- 两类导入的结果显示行数或批次号；失败原因持续显示在页面；期限导入有错误行时结果使用警告样式，并可查看行日志。
- 切换导入类型保留已选文件、预览和复核状态。新 PDF 上传仍不支持。

## 仍需业务确认的边界

1. 既有模型没有发票商品制造年、明确的合同总额字段。相关列显示「—」，不将发票合计或订单金额当作合同总额。
2. 期限原资料没有明确的出口管理编号与制造商映射；主监视表中显示空值，不只凭合同编号自动关联可能属于多个设备的出口。
3. 旧正式包装只有 `length_mm`，界面使用「D / 長さ (mm)」并说明显示的是既有长边值；并没有重写为新的深度数据。
4. 既有正式出口和 Excel 原始档案继续保持原先只读。当前编辑功能针对手工未确定记录。若要修改正式出口、把手工数据提升为正式出口，需要补齐客户、目的地、发货人及明确设备/包装的选择和审核规则。
5. 手工合同号按本次要求拦截疑似重复；以后若允许同合同多设备、多包装行，应先确认对应业务键与新增行流程，不能直接按合同覆盖。
6. 未自动推断监视义务、状态、下一次确认日或缺失期限。已有手工监视值与原导入年度值分别保留。

## 修改文件

以下路径均相对项目根目录；「新增」与「修改」以本次开始前源码备份为准。

### 前端新增

- `frontend/src/businessModules.ts`
- `frontend/src/registrationFields.ts`
- `frontend/src/api/display.ts`
- `frontend/src/views/HomeView.vue`
- `frontend/src/views/ExportSourceDetail.vue`
- `frontend/src/views/LegacyExportList.vue`
- `frontend/src/views/RegistrationForm.vue`
- `frontend/src/views/RegistrationDetail.vue`
- `frontend/tests/business.spec.ts`

### 前端修改

- `frontend/src/router/index.ts`
- `frontend/src/composables/pageNavigation.ts`
- `frontend/src/components/PageNavigation.vue`
- `frontend/src/views/LayoutView.vue`
- `frontend/src/views/LoginView.vue`（仅登录成功后的默认地址改为首页）
- `frontend/src/views/ExportList.vue`
- `frontend/src/views/ImportView.vue`
- `frontend/src/components/PackingImportPanel.vue`
- `frontend/src/components/DeadlineImportPanel.vue`
- `frontend/src/components/DeadlineSearch.vue`
- `frontend/src/components/MonitorRecords.vue`
- `frontend/src/style.css`
- `frontend/tests/navigation.spec.ts`
- `frontend/tests/search.spec.ts`

### 后端新增

- `backend/src/main/java/jp/co/tradeplatform/export/BusinessExportController.java`
- `backend/src/main/java/jp/co/tradeplatform/export/RegistrationController.java`
- `backend/src/main/resources/db/migration/V6__manual_export_registration.sql`
- `backend/src/test/java/jp/co/tradeplatform/export/RegistrationValidationTest.java`

### 后端修改

- `backend/src/main/java/jp/co/tradeplatform/deadline/DeadlineController.java`
- `backend/src/main/java/jp/co/tradeplatform/config/ReadOnlyRecordsController.java`

### 验证脚本与说明

- `tests/integration/compose.business.yml`
- `tests/integration/.gitignore`
- `tests/integration/business_api.py`
- `tests/integration/business_browser.cjs`
- `tests/integration/retention_snapshot.py`
- `tests/integration/acceptance_smoke.cjs`
- 本文档。

未修改 `SecurityConfiguration.java`、`frontend/src/api/http.ts`、原有数据库迁移、原 Excel/CSV 解析器及文件保留规则。

## 验证结果与数据保留

- TypeScript 检查、Vite 正式构建、Docker 前后端构建及 Java 单元测试通过。
- Playwright 24项检查全部通过：四入口、原搜索/CSV兼容、保留筛选与页码、四条件/结果切换、登记校验与错误保留、导入确认/反馈、监视、窄屏、登录返回、退出和会话过期。
- 独立 `trade-business-qa` 栈使用 tmpfs 测试库 `trade_feature_test`。真实 HTTP/PostgreSQL 测试覆盖权限/CSRF、校验、精度/NULL、重复、并发、版本冲突、真实 OOXML 导入、去重/确认、CSV失败回滚、实际发票明细及监视原记录。
- 独立环境还执行了真实浏览器登录、新建、按 ID 编辑、查询/切换、监视详情、窄屏与退出；无浏览器运行错误。测试栈已清理。
- 验收环境迁移完成后、登录冒烟检查前，原有24张表的记录数及完整行内容摘要均与迁移前一致；新登记表为0行。
- 原公网地址已完成真实登录→首页→四入口→返回首页→退出检查，没有上传文件或修改业务记录。验收登录会正常更新账号的最后登录时间。
- 原公网查询返回包装资料2718行、监视记录2条、Invoice 0条；按真实空结果显示，没有补造发票数据。
- 数据库及公网隧道容器未重建，原数据库/附件卷保留。

### 备份与回退资料

`backups/business-menu-20261108/`（不提交Git）：

- `original-source.zip`、`manifest.json`：修改前源码与摘要。
- `database-before-v6.dump`：迁移前完整数据库备份。
- `data-before.json`、`data-after.json`：逐表记录数与内容摘要。
- `runtime-before.txt`：更新前容器镜像与启动时间。
- `backend-rollback/app.jar`：原运行后端JAR。
- `frontend-rollback/html/`：原运行前端文件及Nginx配置。
- `qa-preview/`：独立测试环境的页面验证截图。

保留本地回退镜像 `trade-platform-backend:before-business-menu-20261108`、`trade-platform-frontend:before-business-menu-20261108`。
旧运行镜像的部分底层内容在Docker中已无法引用，因此回退镜像由原运行JAR和前端文件在当前兼容的Java21/Nginx基础镜像上恢复。没有把原环境变量中的密码写入回退构建文件。
回退界面/程序时保留新增表和已保存数据，不应直接用迁移前备份覆盖已有新业务记录。
