# 数据库表清单

v1.0（迁移到 V16）的 public 模式：16 张实体表（15 张应用表、1 张迁移历史表），另有 4 个视图。以下仅列结构用途，不含账号密码或业务记录。

| 分组 | 表名 | 用途 |
| --- | --- | --- |
| 账号 | m_user | 用户账号、角色、登记/导入授权和账号状态 |
| Packing | t_packing_import_batch | Excel 导入批次、来源文件及原文件 |
| Packing | t_packing_source_row | Excel 原始明细、来源行号和修改覆盖值 |
| Packing | t_export_registration | パッキングリスト的手工登记 |
| Invoice | t_invoice_import_batch | Excel 导入批次、来源文件及原文件 |
| Invoice | t_invoice_source_row | Excel 原始明细或手工登记的 Invoice（无 Excel 批次/行号）、精确金额及修改覆盖值 |
| 五年监视 | t_deadline_contract | 监视资料的契约信息 |
| 五年监视 | t_deadline_equipment | 监视资料的设备信息 |
| 五年监视 | t_deadline_permit | 许可、期限、负责人和原始资料 |
| 五年监视 | t_deadline_year | 第一至第五年的监视记录 |
| 五年监视 | t_deadline_import | 导入批次和原文件 |
| 五年监视 | t_deadline_import_row | 导入行、处理结果及许可记录关联 |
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

削除済みデータ不是一张独立表：相关业务记录使用删除标记，画面统一查询这些记录。清理通知仅删除 t_notification 的本人通知，不删除两个审计表中的历史。

V16 之后新增的表：t_backup_run、t_backup_offsite（V17，备份和事务所 PC 复制的记录）；t_notification_sent（V20，已发送过的通知键，通知删除后仍保留，防止每天的检查把同一提醒再发一次）。

V16 删除了最初原型留下的 14 张表（客户、商品、受注、出口案件、正式 Invoice/Packing List、集装箱、出口监视、文档）。这些表从未被正式画面使用，删除时均为空；迁移在任一表有数据时会中止，不删除任何内容。
