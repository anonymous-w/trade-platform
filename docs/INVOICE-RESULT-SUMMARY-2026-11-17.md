# Invoice 检索结果金额汇总

用户确认：当商品、型号、厂家等条件只命中某契约部分明细时，仅合计符合条件的明细，标题后续明确为「検索結果の金額合計」。不把部分结果称为完整契约总额。

## 展示与计算

- 按后续用户要求，主结果表恢复「契約総額」作为原始资料对照，同时保留底部按检索条件计算的金额卡片。两者都使用千位分隔符；筛选部分明细时两者可能不同，不自动覆盖原值。后续为「単価」「明細金額」同样增加千位分隔符，使用共用 `api/display.ts` 的字符串格式化函数，不改变金额、小数精度或原导出值。
- 以契约编号及原币种分组，累加真实明细的 `line_amount`。多个契约分别显示；同契约不同币种分别显示，不换算、不混加。
- 使用全部符合当前已提交条件的结果，不限当前页，不随勾选变化。四个筛选条件继续是部分匹配且按 AND 组合；未提交的输入不改变合计。当前导入来源/批次条件同样适用。
- 缺失金额不补 0：全部缺失显示「—」及未输入件数；部分缺失显示已填写金额合计并明确「入力済み分 ／ 金額未入力 N 件」。真实 0 金额仍显示 0。
- 无币种的记录单独显示「通貨未設定」，不默认为日元。
- 原工作簿的 `contract_total` 不覆盖、不删除，继续在详情与既有原始字段导出中保留；新底部合计是查询计算结果，不写回数据库，不混入逐行导出。

## 实现文件

- 后端 `backend/src/main/java/jp/co/tradeplatform/export/BusinessExportController.java`：原查询返回增加 `summaries` 数组，各项包含 contractNo、currencyCode、amount、rowCount、missingAmountCount。复用相同过滤条件，分页前 PostgreSQL NUMERIC 求和并以字符串返回。只读 REPEATABLE_READ 事务保证同次响应的列表、数量和合计使用相同快照。
- 前端 `frontend/src/components/InvoiceResultsTable.vue` 显示原始契约总额对照列；新增 `InvoiceResultSummary.vue`，直接格式化金额字符串，不使用 Number/浮点；`views/ExportList.vue` 展示汇总并处理请求、失败、清空及页签变化。
- 数据库：无迁移、无新增表、无写入合计或修改原始资料。

## 验证

- 57 项相关前端测试通过，含查询/导出回归、新汇总、分页、AND 条件、未提交输入、清空/无结果/失败、Packing 隐藏汇总、320 至 1920 像素布局。
- `tests/integration/invoice_result_summary_api.py`：真实隔离导入并修正测试记录，验证重复的 999999999 原契约总额不参与计算；高于 JS 安全整数的高精度金额精确；跨页/超出页号同汇总；不同币种、未知币种、部分及全部缺失；批次范围、无结果、普通用户查询、原契约值保留。
- `invoice_result_summary_browser.mjs`：实际 QA 页面核对金额字符串、提示、按契约/商品/型号/厂家组合筛选、四种屏幕；`--public` 仅只读检查 SCN027 四条明细合计 26,270,000 円，并核对进一步筛选后的结果小计。
- 部署 `deploy_invoice_result_summary.py`：完整备份与隔离恢复验证后更新前后端，数据库行、账号、授权及原文件摘要保持不变。不向实际系统导入测试资料。

报告与截图见 `backups/current-invoice-result-summary.txt` 指向目录。
