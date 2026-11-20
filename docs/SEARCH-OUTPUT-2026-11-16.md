# 检索结果勾选下载与打印

已实现并更新原验收系统。本次不更改数据库结构、认证、权限或业务数据，不执行实际清理。

## 使用方式

- 永久清理不再要求输入「完全削除」。保留选中记录清单和最终确认按钮，取消不会提交。
- Packing、Invoice、五年监视、旧版出口、销售、集装箱、包装来源检索及删除记录列表提供统一输出工具。
- 左侧复选框选择当前行，表头勾选当前页；可以跨页继续勾选。独立的「検索結果をすべて選択（N 件）」选择全部检索结果，包含其他页；可取消个别行或「選択解除」。
- 「CSV出力」下载所选记录；「一覧印刷」打开独立打印版并调用浏览器打印，可打印或另存为 PDF。打印版不包含导航、按钮和截断单元格，宽表使用横向纸张和重复表头。
- 输出使用已提交的查询条件，包含当前视图、导入批次范围及高级条件，不使用尚未执行检索的输入。修改检索、切换视图或结果总数改变时清空旧选择；普通翻页保留勾选。
- 输出时重新从真实 API 读取所选范围，逐页取得全部结果。读取失败、总数改变、重复记录或已选项缺失时中止，不下载部分结果；失败保留选择，可重试。数据较多时显示进度并允许中止。
- 没有选中记录或结果为空时，下载和打印按钮禁用。

## 数据输出

- CSV 为 UTF-8 BOM，日文表头，包含连续 No. 和业务列；空字段显示「—」，不补零、不推算日期或状态。
- 数量、尺寸、体积及金额按原值输出；数值不经过 JavaScript 浮点转换。数量单位、金额通货独立显示，不进行换算。
- CSV 正确转义逗号、引号和换行；可能被表格软件解释为公式的文本加安全前缀。文件包含完整文本，页面省略号不进入输出内容。
- 打印使用文本节点创建单元格，来源文字不会被当作 HTML 执行。
- 普通用户沿用原查询权限；没有新增业务数据写入接口。

## 修改文件

- `frontend/src/components/SearchOutput.vue`（新增）：跨页选择、全结果选择、真实分页读取、CSV 下载及独立打印版。
- `frontend/src/searchOutput.ts`、`searchOutputFields.ts`（新增）：共用选择接口、CSV 转义和日文业务字段。
- `frontend/src/views/ExportList.vue`、`DeletedRecords.vue`；`components/DeadlineSearch.vue`、`PackingSourceSearch.vue`、`ExportRecords.vue`、`SalesRecords.vue`、`ContainerRecords.vue`：接入统一工具。
- `components/PackingResultsTable.vue`、`InvoiceResultsTable.vue`、`PackingSourceTable.vue`：可选的行选择支持；导入预览等其他使用场景保持原样。
- `backend/src/main/java/jp/co/tradeplatform/common/SearchExportValueAdvice.java`（新增）：仅对白名单检索接口且带 `X-Export-Values: text` 的输出读取，把记录中的数字序列化为精确字符串。总数、页码及普通检索响应保持原样。
- `backend/src/main/java/jp/co/tradeplatform/export/ContainerController.java`：返回既有 `export_container_id`，避免同一出口多条集装箱记录被误认成同一行。
- 新增后端精度单元测试、前端 `search-output.spec.ts` 和真实浏览器/部署验证脚本；更新相关序号、CSV 和无文字确认测试。

## 验证

- 前后端构建与后端单元测试通过；87 项前端回归通过，覆盖跨页勾选、全结果导出、查询条件保留、超长金额/体积、CSV 文本转义、失败不生成部分文件、打印版和窄屏。
- 隔离环境用实际导入来源和现有记录完成真实下载：Packing 查询 2,698 行、Invoice 查询 976 行、监视查询 1 行；CSV 逐条解析后的数量与 API 总数一致，各视图单条勾选下载均为 1 行。这是当时包含同案件来源投影的历史验证数。2026-11-17 已移除该占位投影；当前 Invoice 查询/导出仅含真实发票，详见 [独立发票来源](SEPARATE-INVOICE-SOURCES-2026-11-17.md)。
- 验证所选打印版包含完整业务字段和所选行，未调用实际打印机；320/390/768/1440 宽度无页面溢出。
- 部署前备份数据库、附件和旧镜像；更新后旧表数量、来源数据/文件及账号摘要保持一致，Flyway 仍为 V10，原公网隧道保持运行。
- 公网仅执行查询、下载、打印内容检查与登录退出，没有提交业务修改、清理或导入请求。

私有证据与备份目录由 `backups/current-search-output.txt` 指向，包含真实 CSV、打印文本、截图、浏览器报告、行数核验和部署 manifest；这些文件含业务数据，不应公开。
