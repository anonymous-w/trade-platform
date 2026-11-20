# 三类 Excel 导入实现与验收（2026-11-16）

**后续部署更新：** 用户随后明确要求更新现有系统并清理旧数据，现已完成，原公网地址可用、业务数据为空。见 [验收环境更新记录](LAB-UPDATE-2026-11-16.md)。下文隔离验收为部署前的验证证据。

**最新模板与界面约定：** 只以用户提供的最新三份 `.xlsx` 为当前导入模板；旧 CSV、集装箱及旧单据入口已从导入页移除，历史追溯默认折叠。见 [最新导入页面调整](LATEST-EXCEL-IMPORT-UI-2026-11-16.md)。

**最新检索展示约定：** Packing/Invoice 列表只展示业务字段，来源类别标记和「取込元」列已移除，文件、批次、工作表及 Excel 行号在详情中保留。见 [检索列精简记录](SEARCH-BUSINESS-COLUMNS-2026-11-16.md)。

本次完成现有 Vue 3 / TypeScript / Element Plus 页面、Spring Boot / JDBC 解析和 PostgreSQL 来源记录的完整链路。工作簿是待核对的历史原资料，不会为了满足正式出口/发票约束而补客户、日期、出口编号或占位业务数据。原文件只读；不执行宏、外部链接或工作簿公式。

## 页面使用

1. 管理员进入「データ取込み」，选择「パッキングリスト集計」「インボイス集計」或「5年間監視データ」。
2. 选择工作簿，点击「プレビュー」。查看文件、工作表、识别表头、明细/案件数、契约数、要确认行数、错误行数和重复批次。明细按 20 条分页，可切换要确认/错误行；每行可查看完整字段、警告及原始单元格。
3. 关键标识错误或结构错误必须修改原文件后重新预览；不能通过勾选确认绕过。缺少公式结果、原表缺项、未定义列等作为要确认项保留原文和来源行，管理员复核后才能保存。
4. 勾选复核声明，点击「原資料として保存」或监视表的「確認して保存」。成功依据是服务器事务保存结果，显示批次、行数、契约数、要确认数。失败保留所选文件和预览。
5. 点击本批次检索入口，进入相应 Packing / Invoice / 监视结果。来源批次筛选与行数可核对，来源批次、文件和 Excel 行号在「詳細」中查看；原文件仍可从导入历史下载。

当前导入页面统一只提供最新三份 `.xlsx`，均限 10 MB，均先预览再确认；旧 CSV、集装箱和旧单据入口已移除。历史记录、原文件和行别日志在默认折叠的历史区查看。

预览不写来源或正式业务表；仍记录现有上传操作通知。确认必须提交当前用户、导入类型、文件及内容哈希绑定的服务器签名证明，30 分钟失效；后端重启后需重新预览。原有身份认证、会话、CSRF、管理员导入权限及读取权限不变。

## 实际工作簿与表头

| 类型 | 实际识别工作表 | 表头 | 数据范围与数量 |
|---|---|---|---|
| Packing | パッキングリスト集計_元データ | Excel 3–4 行 | Excel 5–2722 行：2,718 条明细、151 个契约 |
| Invoice | インボイス集計_元データ | Excel 3 行 | Excel 4–501 行：498 条商品明细、171 个契约 |
| 五年监视 | 期限管理表 | Excel 4 行 | 两个有效案件块：5–7 行和 8–11 行，共 2 案件、2 契约；后续空白编号模板不导入 |

Packing 映射：B 契約番号、C 序号、D 設備名称/名称、E 型番、F 拆开部名称/分解部名称、H 数量/PCS、I/J/K 外寸 MM（W/D/H）、L 重量/KG、M 体積/㎥、N コンテナ、O 出発港、P 目的港、Q 運送費；无独立表头的 G 包装编号沿用现有受限解析，并保留原单元格。实际历史 D:E 合并变体、数量/包装编号换位和 PALLET 明示单位继续保留警告，不扩展为对空白行的无限填充。

Invoice 映射：B CONTRACT NO、C NO、D GOODS、E Model number、F MAKER、H Manufacturing date、I QQT（SET）、J UNIT PRICE（JPY）、K TOTAL（JPY）、L Contract total、M Contract（合同签约方）。G 无表头但部分行有内容：不猜测为制造年月，保存在原单元格并提示核实。界面采用日文列名。

监视映射：B No、C 契約番号、D 輸出許可番号、E 役務許可番号、F 商品名、G 型番、H 経済産業省輸出許可日、I 有効期限、J 貨物輸入後設置日の確認、K 設置完了報告提出期限、L 貨物 B/L 日付、M–Q 一〜五年目、R 担当、S 責任、T 条件。

## 解析和保存规则

- Packing / Invoice 根据实际表头识别工作表和列，拒绝缺少必要表头、重复语义列或多个候选表的歧义。合并值只在 Excel 明确的范围内关联；未合并空白不从上一行推断。
- 明细数量、尺寸、重量、体积、运费、价格均保留原值含义，空白为 null，界面显示「—」。数量/尺寸等合并数值不复制到每个明细，避免重复计算；合同总额允许按明确的合同合并区关联。
- 体积只保留已存值；独立的尺寸一致性提示不会覆盖体积或换算原字段。Packing 原有高精度数值经 JSON 精确解析后以十进制字符串返回页面。
- Invoice 数量和金额使用 Java BigDecimal / PostgreSQL NUMERIC，不通过 JS 浮点重新计算或转换金额；原始字段、缓存值、公式文本和合并范围另存 JSONB。
- Packing 实际有 2,590 个公式，Invoice 有 570 个公式，三份文件都没有缺失的已保存公式结果，也没有 Excel 错误单元格。服务器不求值；负面测试删除缓存后，相应体积/总价为 null 并标记要确认，未存为 0。
- 监视表保留年度原始全角文字和补充行；仅明确且可解析的日期、明确标注的计划/完成日期进入相应字段。未标注的补充日期保留原文，不推断状态、义务或下一次确认日。原数值日期的 Excel serial 与显示格式另存证据。
- 来源文件、SHA-256、工作表、Excel 行号、批次、导入用户、时间、原始/解析字段可追溯。原始文件存入批次 BYTEA，可下载且与上传文件逐字节一致。

## 重复和检索

Packing / Invoice 同文件 SHA-256 或相同规范化内容均显示已有批次，确认接口返回 409，不追加来源明细。更名或仅重打包 ZIP、修改文件元数据不能绕过内容检测。重叠契约但内容不同的文件会警告，不按可变契约号自动覆盖、合并或删除。

监视表显示重复批次和已有匹配记录，既有记录默认 SKIP；全部跳过同文件/同内容时返回已有批次，不新建导入历史。管理员仍可明确选择更新；更新沿用现有组合键、版本校验和事务锁，保留独立 manual_* 字段，不按合同编号单独覆盖。

「輸出管理一覧」四项条件均保持部分匹配。Packing 原资料不含厂家，因此厂家条件不会过滤掉这些有效来源行；Invoice 原资料可按厂家查询。2026-11-17 已按最新要求移除 Packing、手动及未开票出口记录的 Invoice 占位投影，Invoice 仅查询独立导入或已有正式发票，详见 [独立发票来源](SEPARATE-INVOICE-SOURCES-2026-11-17.md)。需要逐批对账时使用导入成功后的带批次入口；解除批次筛选后可看到其他来源或已登记记录，行数自然会变化，不做跨工作簿的猜测合并。

表格保持横向滚动、加载/空结果/失败提示、分页和详情，操作列仍固定，新增来源列不丢弃业务字段。来源详情按日文业务分组，原单元格/公式/合并证据折叠展示，不输出原始 JSON 对象。

## API 与数据库变化

| API | 变化 |
|---|---|
| POST `/api/imports/packing/preview`、POST `/api/imports/packing` | 实际汇总表解析、全行预览、校验计数、签名预览证明、原文件归档 |
| GET `/api/imports/packing/batches/{id}/file` | 新增已归档原文件下载；旧批次未留文件时明确返回 404 |
| POST `/api/imports/invoices/preview`、POST `/api/imports/invoices` | 新增 Invoice 完整预览和事务保存 |
| GET `/api/imports/invoices/batches`、`/batches/{id}/rows`、`/batches/{id}/file` | 新增批次/明细分页/原文件下载 |
| POST `/api/imports/deadlines/preview`、POST `/api/imports/deadlines` | 增加表头/校验信息、签名证明、内容重复检测、严格关键错误拦截和保存统计 |
| GET `/api/business-exports` | 增加真实 Invoice 来源记录及来源信息；可选 `source=packing/invoice`、`batch` 对账筛选 |
| GET `/api/business-exports/details/{kind}/{id}` | 支持 `invoice-source`，返回可读全部字段和来源证据 |
| GET `/api/deadlines`、`/api/deadlines/{id}` | 增加来源批次、文件、工作表、Excel 行号；列表支持批次筛选 |

V7 为增量迁移：新增 `t_invoice_import_batch`、`t_invoice_source_row`；Packing 批次增加原文件/表头、来源行允许实际动态表头起点；监视批次增加内容哈希、行数/契约数/要确认数及表头。没有清库 SQL，没有修改登录表、权限、正式业务非空约束或既有历史数据含义。旧版本来源行继续可查，旧批次未保留的原文件不能追补生成。

路由仍是 `/import`、`/exports`、`/monitor`，没有移除现有详情或内部路由。新增导入类型查询参数 `packing/invoice/monitor`，旧 `type=exports` 仍映射 Packing；成功跳转携带来源类型及批次。现有来源详情路径支持新的 `invoice-source` 类型。

## 需人工确认

- Packing：容器原文有多种历史写法；部分设备/型号或序号未填、D:E 历史合并变体、合并数量/尺寸、少量体积与尺寸不一致，以及原表明确写出的 0。全部保留原值/空值并标出具体行，不能视为已确认正式数据。
- Invoice：19 条制造年月缺项、17 条无表头 G 列有内容、3 条签约方缺项、1 条明细序号缺项、1 条合同总额缺项。共 41 条警告，涉及 41 行。
- 监视：一条计划日期与期限相隔较远、三条只有计划日期标签但缺日期、五条未标注性质的补充年度日期，以及许可栏咨询编号补充。共 10 条警告，涉及 2 个案件。没有推断为完成记录。
- 三类流程均已实现；这些原始资料的缺项属于业务核实内容。正式记录关联/跨表合并仍不自动执行。

## 数据清理与交付边界

详见 [清理方案](BUSINESS-DATA-CLEANUP.md)。清理不在应用启动、构建、部署或导入时执行，脚本只允许显式列出的测试数据库、先备份并校验、按外键顺序删除明确列出的业务表。账号、角色、通知审计、Flyway 历史、配置及物理文件卷保留。

最初开发验收阶段没有连接或改动实际库，只在隔离库验证 V7 并清空测试数据。随后用户明确要求更新现有验收系统并删除旧数据；已在完整备份和独立恢复验证后部署 V7、清空验收环境的旧业务表，并完成原公网地址登录和空数据验证。详见验收环境更新记录。

隔离页面为 <http://127.0.0.1:8188>，运行镜像为 `:three-workbook-qa`，不会覆盖现有 `:lab` 镜像、容器或数据卷。该环境使用临时测试数据库，不作为正式数据存储。


## 隔离验收结果

仅在新建 `trade_workbook_test` 运行以下验证；当前已备份并清空该库的测试业务数据。实际业务库未连接。

| 文件 | 记录 | 契约 | 要确认行/案件 | 警告条数 | 错误 | 浏览器保存批次 | 保存/查询行数 |
|---|---:|---:|---:|---:|---:|---:|---:|
| パッキングリスト集計_データ取込用 (1).xlsx | 2,718 | 151 | 1,113 | 1,492 | 0 | #6 | 2,718 / 2,718 |
| インボイス集計_データ取込用 (1).xlsx | 498 | 171 | 41 | 41 | 0 | #5 | 498 / 498 |
| 5年間監視_データ取込用 (1).xlsx | 2 | 2 | 2 | 10 | 0 | #5 | 2 / 2 |

以上批次为验收证据，已随最终测试清理删除，编号不代表当前仍有业务数据；序列不重置。Packing 明细数与 Invoice 商品明细数本来不同，不以合同编号猜测合并。

- 真实 HTTP API 验证：全部预览不写 25 张业务表；确认保存、逐批分页总数、来源行号全集、契约/设备或商品/型号/制造商查询、详情、原文件 SHA-256 下载一致。
- Invoice 498 行单价和明细总额与独立读取的 OOXML 缓存逐项 Decimal 核对，合同总额精度保持；Packing 原始高精度体积保持。
- 监视 2 案件产生 10 个原始年度记录，逐条原文一致，不生成 manual_* 计划/完成/状态；来源字段及附件关联可查。
- 重复同文件及相同内容的不同 ZIP 均识别且不追加记录；缺合同的三个负面样本均不能保存；缺公式缓存的 Packing/Invoice 负面样本均为 null 并警告。
- 匿名查询需登录，USER 角色三类预览与保存均 403，缺预览证明/未复核均不能确认。通知和退出登录沿用原行为。
- 真实浏览器逐类选择文件、预览、确认、服务端保存、成功统计、批次检索、详情、重复提示均通过。模拟一次 503 只用于失败保留测试，随后重试使用真实后端成功保存，不以模拟响应作为成功证据。
- 浏览器详情与查询检查 320/390/768/1024/1920 像素宽度；无整页横向溢出，宽业务表内部滚动，无页面脚本错误或未注册组件警告。
- 重启独立后端后记录仍可查询；SCN02 部分匹配 Packing 57 行、Invoice 14 行；正式出口和发票表均为 0。
- 后端 65 个单元测试：64 通过、1 个需私有文件环境变量的可选单元测试跳过、0 失败；实际私有工作簿已由独立 HTTP 和真实浏览器测试覆盖。前端 54 项回归测试全部通过，TypeScript/Vite 构建通过。
- 最后验证三类列表及来源批次历史均为空；清理保留 2 个测试账号、角色、通知与 Flyway V7。

私有证据（`backups/` 已忽略，不进入版本库）：

- [全部预览统计和逐行警告](../backups/three-workbook-import-20261116/actual-import-results.json)
- [实际浏览器保存批次和流程结果](../backups/three-workbook-import-20261116/actual-browser-results.json)
- [重启后持久化与查询对账](../backups/three-workbook-import-20261116/browser-persistence-check.json)
- [最终空数据状态](../backups/three-workbook-import-20261116/final-empty-state.json)
- [后端单元测试报告](../backups/three-workbook-import-20261116/backend-unit-reports)
- [Packing 页面截图](../backups/three-workbook-import-20261116/actual-packing-search.png)、[Invoice 页面截图](../backups/three-workbook-import-20261116/actual-invoice-search.png)、[监视页面截图](../backups/three-workbook-import-20261116/actual-monitor-search.png)
- [Invoice 详情截图](../backups/three-workbook-import-20261116/actual-invoice-detail.png)、[监视窄屏详情](../backups/three-workbook-import-20261116/actual-monitor-mobile.png)

可重复测试（只针对专用 QA 环境，需已有 `.env.workbooks` 和本地私有工作簿副本；API/浏览器验证前业务表应为空）：

```powershell
python tests/integration/actual_workbooks_api.py
# 此步骤先备份，再仅清理专用 QA 库，为浏览器完整导入留空
python tests/integration/reset_workbook_test_db.py --backup-and-clear
node tests/integration/actual_workbooks_browser.mjs
# 重启专用 backend 后执行只读核对
python tests/integration/verify_workbook_persistence.py
```

## 修改文件

下列清单仅为本次改动；未改认证配置、权限控制或既有迁移文件。

| 文件 | 变化 |
|---|---|
| `backend/src/test/java/jp/co/tradeplatform/deadline/DeadlineParserTest.java` | 修改 |
| `backend/src/test/java/jp/co/tradeplatform/importdata/ImportPreviewTokensTest.java` | 新增 |
| `backend/src/test/java/jp/co/tradeplatform/importdata/InvoiceWorkbookParserTest.java` | 新增 |
| `backend/src/test/java/jp/co/tradeplatform/importdata/PackingWorkbookParserTest.java` | 修改 |
| `backend/src/main/resources/db/migration/V7__invoice_source_and_import_evidence.sql` | 新增 |
| `backend/src/main/java/jp/co/tradeplatform/deadline/DeadlineController.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/deadline/DeadlineParser.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/export/BusinessExportController.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/ImportContentHashes.java` | 新增 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/ImportPreviewTokens.java` | 新增 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/InvoiceImportController.java` | 新增 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/InvoiceWorkbookParser.java` | 新增 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/PackingImportController.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/PackingSourceView.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/PackingWorkbookParser.java` | 修改 |
| `backend/src/main/java/jp/co/tradeplatform/importdata/WorkbookSourceSupport.java` | 新增 |
| `frontend/src/businessDetailPresentation.ts` | 修改 |
| `frontend/src/exportResultFields.ts` | 修改 |
| `frontend/src/components/DeadlineImportPanel.vue` | 修改 |
| `frontend/src/components/DeadlineSearch.vue` | 修改 |
| `frontend/src/components/DeadlineSourceFields.vue` | 修改 |
| `frontend/src/components/ImportPreviewSummary.vue` | 新增 |
| `frontend/src/components/InvoiceResultsTable.vue` | 修改 |
| `frontend/src/components/PackingImportPanel.vue` | 修改 |
| `frontend/src/components/PackingResultsTable.vue` | 修改 |
| `frontend/src/components/RawSourceCells.vue` | 新增 |
| `frontend/src/components/SourceProvenance.vue` | 新增 |
| `frontend/src/components/WorkbookSourceImportPanel.vue` | 新增 |
| `frontend/src/components/WorkbookSourceRows.vue` | 新增 |
| `frontend/src/views/BusinessRecordDetail.vue` | 修改 |
| `frontend/src/views/ExportList.vue` | 修改 |
| `frontend/src/views/ImportView.vue` | 修改 |
| `frontend/tests/business.spec.ts` | 修改 |
| `tests/integration/actual_workbooks_api.py` | 新增 |
| `tests/integration/actual_workbooks_browser.mjs` | 新增 |
| `tests/integration/business_api.py` | 修改 |
| `tests/integration/compose.workbooks.yml` | 新增 |
| `tests/integration/inspect_import_workbooks.py` | 新增 |
| `tests/integration/reset_workbook_test_db.py` | 新增 |
| `tests/integration/verify_workbook_persistence.py` | 新增 |
| `tests/integration/workbook_test_support.py` | 新增 |
| `scripts/cleanup/preview.sql` | 新增 |
| `scripts/cleanup/execute-test-only.sql` | 新增 |
| `docs/BUSINESS-DATA-CLEANUP.md` | 新增 |
| `docs/THREE-WORKBOOK-IMPORT-2026-11-16.md` | 新增 |
