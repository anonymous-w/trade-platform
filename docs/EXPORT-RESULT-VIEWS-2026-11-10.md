# 輸出管理一覧：检索与两类结果视图（2026-11-10）

## 检索条件

四项均为可选，多个条件按 AND 组合：

| 字段 | 条件 |
|---|---|
| 設備名称 | 部分匹配 |
| 型番 | 部分匹配 |
| 契約番号 | 完全匹配 |
| メーカー | 部分匹配 |

保留服务器原有参数校验及 `%`、`_` 字面匹配规则。桌面以两列排列；窄屏单列。
「クリア」清空全部条件并恢复第一页。「検索」应用输入条件。
翻页与视图切换使用已提交的查询；未提交的输入也保留在表单内。

## 两个结果视图

- Packing List：`/exports?type=packing`
- Invoice：`/exports?type=invoice`

通过「機能区分」切换，采用独立表格组件，保留搜索条件。新请求完成前清除另一类型的旧行；迟到响应不会串入当前视图。
视图地址与界面状态同步，保留原有分页、加载、失败重试和空结果提示。

### 图2：Packing List

契約番号（CONTRACT NO）、序号、設備名称分组（名称／型番）、分解部名称、数量与原单位、外寸 MM 分组（W／D／H）、重量 KG、体积 m³、コンテナ、出発港、目的港、運送費、詳細。

- 包装原资料中的序号读取原有 `data.rawCells.C.value`，保留前导零和原文；不再将 Excel 行号作为序号显示。
- 原 Excel 行号、厂家、文件名及批次等仍可在详情查看。
- 正式包装使用原包装行号；没有序号的手工记录显示「—」。
- 正式包装的 D 栏继续展示原模型中的长度值，并在页面说明其含义；没有修改或换算原数据。
- 原资料／手工未确定分类仍显示在合同单元格中，不计入正式出口或实际箱数。

### 图3：Invoice

CONTRACT NO、NO、GOODS、Model number、MAKER、Manufacturing date、QGT、UNIT PRICE、TOTAL、Contract tot、Contract（契約先）、詳細。

- 用户已确认末列 Contract 表示合同签约方名称。
- 通货、数量单位取实际记录值；统一为 JPY／SET 时表头显示 JPY／SET，其他或混合值显示实际单位或「原通貨／原単位」，不换算。
- 发票编号、发票合计、通货等额外字段保留在详情。
- 列表使用真实发票及明细；缺少明细的发票头不从其他设备补造商品行。

两类宽表都保留全部业务列，可横向滚动；「詳細」固定在右侧。

## 完整详情

新增受保护路由：`/exports/results/:kind/:id`。

新增只读 API：`GET /api/business-exports/details/{kind}/{id}`。
kind 限定为 `source`、`registration`、`export`、`invoice`，按记录 ID 定位；无记录返回404。

详情展示：

- 所选列表的全部列，以及列表外的已有业务字段。
- 原资料记录的全部字段、原始 JSON／单元格、解析疑点、所属导入批次全部字段。
- 手工记录的全部字段和版本、创建／更新时间等。
- 正式出口的所选包装／设备、包装头、发票头／所选明细、明确关联的商品主数据、箱型依据和受注记录。

小数和原 JSON 以字符串传输，避免浏览器将原数值舍入。
保留原资料查看、既有出口详情、原票预览及原权限允许的手工编辑入口。
返回列表保留原视图、筛选、页码及缓存结果。旧详情路由没有删除。

## 数据边界

原模型没有可靠的运送费、制造年月、明确合同总额和合同签约方字段，本次对应列显示「—」。
没有从截图录入示例数据，没有将客户／收货人当成合同签约方，也没有把发票合计当作合同总额。
没有增加数据库迁移；本次后端变化仅为只读查询和详情接口。登录认证、角色边界、导入解析和原资料保留规则不变。

## 修改文件

- `frontend/src/views/ExportList.vue`
- `frontend/src/components/PackingResultsTable.vue`（新增）
- `frontend/src/components/InvoiceResultsTable.vue`（新增）
- `frontend/src/views/BusinessRecordDetail.vue`（新增）
- `frontend/src/exportResultFields.ts`（新增）
- `frontend/src/router/index.ts`
- `backend/src/main/java/jp/co/tradeplatform/export/BusinessExportController.java`
- `frontend/tests/business.spec.ts`
- `tests/integration/export_results_api.py`（新增）
- `tests/integration/export_results_browser.cjs`（新增）
- 本说明文件。

## 验证

- 前后端正式构建、TypeScript 校验及 Java 单元测试。
- 27项 Playwright 检查，包括原有功能、两张表的分组列、完整详情、混合通货／单位、快速切换与窄屏。
- 临时 `trade_feature_test` 数据库中的真实 API 检查：原序号「007」与 Excel 行5分离；小数精度、空值、原单元格、发票头／明细关联、权限和全部业务字段。
- 独立测试环境中的真实浏览器检查：查询、两类视图、详情、返回条件、JPY／USD、SET／PCS、横向滚动、320／390px与退出。
- 测试数据只在独立测试库中使用；验收库没有上传测试文件或创建测试记录。

源码备份、回退镜像记录及验证截图位于 `backups/export-views-20261110/`，不提交Git。

## 验收发布结果

已更新原公网服务：

- <https://graduates-sara-integral-expo.trycloudflare.com/exports?type=packing>
- <https://graduates-sara-integral-expo.trycloudflare.com/exports?type=invoice>

公网真实登录、四入口、两类结果表、选中原资料的全列详情、返回列表、窄屏及退出检查均通过。
验收库仍为2718行包装查询结果、0条Invoice和2条期限记录；Invoice按真实空结果展示。
更新前后全部原有业务表的行数和内容摘要一致，数据库版本仍为V6。数据库及公网隧道容器未重建。
真实验收检查没有上传测试文件或创建业务记录；隔离QA容器和临时测试数据库已清理。
