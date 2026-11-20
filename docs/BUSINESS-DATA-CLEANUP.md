# 业务数据清理审查方案

**后续授权记录：** 用户明确要求更新现有验收系统并删除旧数据后，已使用单独、绑定实际验收库实例的一次性审查 SQL 完成备份、清理和核验。详见 [更新记录](LAB-UPDATE-2026-11-16.md)。下面可重复使用的测试库脚本保护保持不变。

本方案不自动执行。普通 Excel 导入、应用启动、Flyway、构建和部署都不调用清理脚本。默认只做清单查看；执行脚本只允许数据库名 `trade_workbook_test` 或 `trade_feature_test`，不接受生产/验收库名称。

## 备份与执行前提

1. 先确认目标是可丢弃的本地/测试环境，停止该环境的导入和编辑，核对数据库名、容器、连接字符串。不要复制实际环境凭据到本脚本。
2. 用 `pg_dump -Fc -f` 在数据库容器内生成完整备份，再用 `docker cp` 拷贝到受控目录；Windows PowerShell 不用文本重定向处理二进制 dump。比较内外 SHA-256，并用 `pg_restore --list` 验证。正式使用前还应在独立库演练恢复。
3. 同时备份 `.env` / 部署配置和实际文件存储卷；备份含敏感业务数据，应限制访问。脚本不删除任何文件卷。
4. 查看 `scripts/cleanup/preview.sql` 输出的每表数量和外键边，再审查执行 SQL。新出现的未列明子表引用会阻止执行，需要重新审查。
5. 仅人工确认后执行 `scripts/cleanup/execute-test-only.sql`，必须显式传入 `confirm_cleanup=DELETE_LISTED_TEST_BUSINESS_DATA` 和 `backup_verified=YES`。缺参、未核实备份或非允许数据库名均报错退出。

仅针对本次独立 QA 的便捷命令（连接目标被固定在脚本中）：

```powershell
# 默认只读查看，不删除
python tests/integration/reset_workbook_test_db.py

# 人工审查后才执行：自动先生成并验证 QA 备份，再清理指定 QA 业务表
python tests/integration/reset_workbook_test_db.py --backup-and-clear
```

这不是清理正式库的通用连接工具；没有指定其他容器/数据库的命令行参数。要清理其他数据库，必须另行审查方案，不能简单放宽保护名单。

## 明确列出的删除顺序

下表每一行按从左到右的顺序执行；先子表再父表。实际 SQL 是逐表 `DELETE FROM public.<明确表名>`，不使用 `TRUNCATE CASCADE`，不动态拼接任意删除目标，不重置序列。

| 顺序 | 删除表 | 主要依赖 |
|---|---|---|
| 0 | `t_business_record_audit` | V8/V9 新增的记录变更历史，引用包装、发票、手工登记和监视记录；必须先于这些父表删除 |
| 1–6 | `t_deadline_import_row` → `t_deadline_year` → `t_deadline_permit` → `t_deadline_equipment` → `t_deadline_contract` → `t_deadline_import` | 日志引用批次/许可，年度引用许可，许可引用设备，设备引用合同 |
| 7–8 | `t_invoice_source_row` → `t_invoice_import_batch` | 来源明细引用来源批次 |
| 9–10 | `t_packing_source_row` → `t_packing_import_batch` | 来源明细引用来源批次 |
| 11–12 | `t_export_registration` → `t_document` | 手工登记；文档元数据引用既有出口/发票/包装/订单 |
| 13–14 | `t_export_monitor_check` → `t_export_monitor` | 检查记录引用监视记录 |
| 15–17 | `t_packing_list` → `t_packing_list_header` → `t_export_container` | 包装明细引用包装表头/出口项目，集装箱引用出口 |
| 18–21 | `t_invoice_detail` → `t_invoice` → `t_export_item` → `t_export` | 发票明细引用发票/出口项目，发票及项目引用出口 |
| 22–25 | `t_order_detail` → `t_order` → `m_product` → `m_customer` | 订单明细引用产品，订单引用客户；前述出口也引用这些记录 |

执行前查询数据库真实外键。脚本会拒绝未列明表对上述表的外键引用，并在单个事务内锁住列明表、逐表删除和核验；任一步失败全部回滚。

## 明确保留

- `m_user`：所有账号、密码哈希、角色、锁定状态等；现有权限由账号角色及应用控制。
- `t_user_management_audit`：V11 后新增的用户/角色/密码重置操作历史，不属于业务数据清理范围。
- `flyway_schema_history`：迁移历史。
- `t_notification`：操作通知/审计。清理后仍可能显示旧业务操作的通知，这是保留审计的预期结果。
- 所有未列入删除表清单的数据表及系统配置；当前没有需要删除的独立系统配置表。
- 所有上传/附件物理文件卷、目录和 `.env` 配置。`t_document` 元数据删除后，文件可能成为孤立文件，本脚本故意不删除它们；如需处理必须单独列清文件、说明并备份。

来源批次中的 `file_content` BYTEA 属于列明业务表，删除批次时相应数据库附件一并删除，因此完整数据库备份不可省略。其他物理文件卷不受影响。

## 清理后检查与恢复

1. 列明 26 张业务表（V8/V9 后包含记录变更历史）均为 0；账户、通知、Flyway 全行摘要与清理前一致，脚本内已强制核验。清空历史仅适用于本节明确列出的测试库清理；页面上的可恢复删除始终保留历史。
2. 使用现有账号登录，业务列表和批次历史为空，保留的角色权限、登出及会话行为正常。
3. 检查物理文件卷、配置文件和镜像仍存在。序列未重置，因此下次批次 ID 不一定从 1 开始。
4. 如需恢复，先停止写入；将已验证 dump 恢复到新的隔离空数据库核对，不直接覆盖实际数据库。核对账号、业务数量、附件及 Flyway 版本后再决定环境切换。

本次只在新建 `trade_workbook_test` 隔离库执行验证。已测试无确认参数、`backup_verified=NO`、以及同一个隔离服务器上的非允许库名均拒绝；没有连接或清空用户实际数据库。
