# 契约编号顺序与分页位置

最终按用户澄清执行：保留契约编号升序，不采用新增时间优先，也不新增创建后自动跳到第一页的行为。

- `BusinessExportController.java` 主结果排序为 `contract_no ASC NULLS LAST, kind, record_id, export_id NULLS FIRST`：契约编号为主要顺序，同契约内用来源和记录 ID 保持稳定。Packing/Invoice、普通查询和导出使用相同查询，不改存储数据。
- `ExportList.vue` 调整为「结果表格 → 右侧分页 → 検索結果の金額合計」。合计仍基于全部检索结果，分页不改变合计；小屏下分页也保持右对齐。
- 没有数据库迁移、索引或业务数据变更。新增优先的实验改动未部署，相关创建/导入流程的页码行为保持原样。

验证：19 项相关前端测试通过，含分页/汇总位置、原登记和编辑返回、查询导出；隔离 API 用不同创建顺序、手动/导入/正式记录验证契约升序、跨页唯一及稳定、汇总跨页不变。真实 QA/验收页面只读验证翻页与 1440/1024/390/320 像素布局。

辅助脚本：`tests/integration/contract_order_pagination_api.py`、`contract_order_pagination_browser.mjs`、`deploy_contract_order_pagination.py`。部署前完整备份并隔离恢复核对，实际数据库不写测试记录，不清理任何数据。

报告见 `backups/current-contract-order-pagination.txt` 指向目录。
