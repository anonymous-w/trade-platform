# Packing 与 Invoice 独立数据来源

按最新业务要求替代原「同案件两个视图」逻辑：独立导入的 Invoice Excel 已完整保存，不再从 Packing 或其他未开票资料生成发票占位行。

## 查询规则

- Packing 继续展示 Packing 导入来源、手动登记及原正式出口/包装数据。
- Invoice 仅展示 `v_invoice_source_row`（Invoice Excel 来源）及原 `t_invoice / t_invoice_detail` 真实发票记录。
- 移除 Invoice 查询中的 Packing 来源投影、手动登记投影、未关联发票的出口设备占位行。只有 Packing、没有发票时，Invoice 返回空结果。
- 不按契约/设备猜测合并，也不删除存在缺失字段的真实 Invoice 明细；原值缺失仍显示「—」。两份真实发票记录不会仅因名称相同被擅自合并。
- 移除的是查询 UNION 分支，没有删除任何原始 Packing、手动、发票或正式业务记录，文件、批次、详情、修改历史和权限保留。
- 页签切换保留当前已提交搜索条件；原视图的导入来源/批次不适用于目标视图时解除该限制。旧的 Invoice + Packing 批次链接不再将 Packing 映射为 Invoice。
- 列表、总数、分页、CSV/打印统一使用现有 `/api/business-exports` 数据查询，前端不假过滤、也不生成占位数据。

## 文件及数据库

- 后端：`backend/src/main/java/jp/co/tradeplatform/export/BusinessExportController.java`。
- 前端：`frontend/src/views/ExportList.vue`。
- 无新增接口或迁移，无数据库清理。既有发票详情、Packing 详情继续可用。
- 更新 `frontend/tests/business.spec.ts` 验证双向批次清除、旧链接及保留条件。
- 新增 `tests/integration/separate_invoice_sources_api.py`、`separate_invoice_sources_browser.mjs`、`deploy_separate_invoice_source.py`；旧 `invoice_projection_api.py` 改为当前独立来源验证入口。

## 验证

- 64 项相关前端测试通过：业务页、搜索/页签/批次、导航、查询结果导出和打印。
- 实际隔离 API：手动记录与 Packing 单独存在时 Invoice 为 0；同契约导入两条 Packing、两条 Invoice 后，Invoice 为 2 而非 4；按契约、商品、型号、厂家部分匹配；分页不重叠；导出精确值查询只含 Invoice；重复预览仍提示；来源文件及全部原行保留。
- 正式发票兼容：隔离测试建立真实正式发票和另一未开票设备，Invoice 仅显示真实发票，不追加未开票设备占位行。普通用户查询权限保留。
- 实际隔离页面：从 Packing 批次进入，查询后切 Invoice，批次限制解除、条件保留；两条实际明细、CSV 两条、详情返回有效。
- 验收环境：完整备份、SHA-256 与隔离恢复核对，前后数据库记录数量、账号授权、原始来源值/文件摘要保持不变，再只读核对 SCN024 Invoice 结果。

报告见 `backups/current-separate-invoice-source.txt` 指向目录。测试数据仅导入固定隔离 QA，未导入实际系统。
