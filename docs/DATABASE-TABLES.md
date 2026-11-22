# 当前数据库表清单

2026-11-17 只读核对当前运行数据库 public 模式：30 张实体表（29 张应用表、1 张迁移历史表），另有 4 个视图。以下仅列结构用途，不含账号密码或业务记录。

| 分组 | 表名 | 用途 |
| --- | --- | --- |
| 基础资料 | m_user | 用户账号、角色、登记/导入授权和账号状态 |
| 基础资料 | m_customer | 客户资料 |
| 基础资料 | m_product | 商品资料 |
| 出口 | t_export | 出口案件 |
| 出口 | t_export_item | 出口设备/商品明细 |
| 出口 | t_export_container | 出口集装箱关联 |
| 出口 | t_export_monitor | 原有出口监视信息 |
| 出口 | t_export_monitor_check | 原有出口监视确认记录 |
| 出口 | t_export_registration | 页面手动登记的数据 |
| Packing | t_packing_list_header | 正式包装清单头信息 |
| Packing | t_packing_list | 正式包装清单明细 |
| Packing | t_packing_import_batch | Excel 导入批次、来源文件及原文件 |
| Packing | t_packing_source_row | Excel 原始明细、来源行号和修改覆盖值 |
| Invoice | t_invoice | 正式发票信息 |
| Invoice | t_invoice_detail | 正式发票明细 |
| Invoice | t_invoice_import_batch | Excel 导入批次、来源文件及原文件 |
| Invoice | t_invoice_source_row | Excel 原始明细或明确标记的手动 Invoice、精确金额及修改覆盖值 |
| 五年监视 | t_deadline_contract | 监视资料的契约信息 |
| 五年监视 | t_deadline_equipment | 监视资料的设备信息 |
| 五年监视 | t_deadline_permit | 许可、期限、负责人和原始资料 |
| 五年监视 | t_deadline_year | 第一至第五年的监视记录 |
| 五年监视 | t_deadline_import | 导入批次和原文件 |
| 五年监视 | t_deadline_import_row | 导入行、处理结果及许可记录关联 |
| 销售 | t_order | 销售订单 |
| 销售 | t_order_detail | 销售订单明细 |
| 文件 | t_document | 文档/附件信息 |
| 通知 | t_notification | 按账号保存的操作通知及已读状态 |
| 操作历史 | t_business_record_audit | 业务数据修改、删除、恢复及永久删除审计 |
| 操作历史 | t_user_management_audit | 用户账号、角色和权限等变更审计 |
| 系统 | flyway_schema_history | 数据库迁移版本历史 |

## 视图（不计入上面的表数量）

| 名称 | 用途 |
| --- | --- |
| v_packing_source_row | Packing 原始数据与修改覆盖值的查询视图 |
| v_invoice_source_row | Invoice 原始数据与修改覆盖值的查询视图 |
| v_deadline_permit | 监视许可与修改覆盖值的查询视图 |
| v_deadline_year | 年度监视记录与修改内容的查询视图 |

回收站不是一张独立表：相关业务记录使用删除标记，回收站统一查询这些记录。清理通知仅删除 t_notification 的本人通知，不删除两个审计表中的历史。

主导航隐藏的原有销售和正式业务表仍保留，用于兼容既有数据及内部关联。

V13 为 Invoice 来源表增加手动登记归属及时间字段，手动行无虚构 Excel 批次/行号；三类登记详见 [三类手动登记](THREE-REGISTRATION-TYPES-2026-11-17.md)。
