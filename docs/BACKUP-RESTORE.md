# 数据备份与恢复

## 自动备份

- Windows 计划任务 **TradePlatformDailyBackup** 每天按主机时间 12:30 执行 `scripts\lab.ps1 -Action backup`。错过计划时会尝试补跑，运行需要 Windows 账号已登录、Docker Desktop 已就绪。重启后检查本轮日志，必要时手动补一次。
- 也可以手动双击 `08-backup.cmd`。
- 默认备份位置是项目文件夹旁的 `trade-platform-backups\<日期-时间>\`。当前旧机为 `D:\platform\trade-platform-backups\`。新机从脚本输出确认目录。同机的两个盘符可能位于同一物理磁盘，异机副本需要单独配置。
- 每份备份包含：
  - `database.dump`：PostgreSQL 完整备份（`pg_dump -Fc`，生成后已用 `pg_restore -l` 校验可读）
  - `manifest.txt`：SHA-256、大小、主要表的行数
- 三种 Excel 导入的原文件保存在数据库中，所以 `database.dump` 就是系统的全部数据。2026-11-22 之前的备份里还有一个空的 `documents\` 文件夹，可以忽略。
- 只保留最新 14 份，更早的自动删除。运行记录见 `backup.log`（`OK` / `FAILED`）。
- Docker Desktop 未启动或系统未运行时备份会失败，并在 `backup.log` 记录 `FAILED`。建议偶尔看一眼。
- 想改变保存位置：设置环境变量 `TRADE_BACKUP_DIR`。
- 第二份备份：在 `.env.lab` 写 `BACKUP_COPY_DIR=<NAS 或另一台电脑的共享文件夹>`。脚本先复制到临时目录，校验通过后才公布完整备份。复制失败记为 `FAILED`，本地备份可用，计划任务报告失败。第二份的保留和只读快照由接收端管理。
- 外部备份告警：如有独立的心跳监测服务，在 `.env.lab` 设置其私有 HTTPS 地址 `BACKUP_HEARTBEAT_URL`。脚本用 POST 报告备份成功，配置了异机复制时须复制成功才报告。建议监测服务按每日 12:30、宽限 2 小时设置缺报提醒。将心跳地址按密钥保管。
- 新电脑上用 `10-register-tasks.cmd` 登记这个计划任务。
- 整个系统搬到另一台电脑见 [Windows 正式上线与搬迁手册](WINDOWS-RELEASE.md)。恢复后沿用原账号和密码。

## 恢复演练（不影响正式数据）

每次更换主机或备份位置后，优先从实际保存的异机副本演练。先按[迁移手册](WINDOWS-RELEASE.md)第 3 节核对 SHA-256，再把以下示例路径换成经校验的备份路径。以下命令只启动一个临时数据库，数据放在内存中，且不发布端口。用一个有足够内存的环境执行。

```powershell
$dump = 'D:\platform\trade-platform-backups\20261125-151453\database.dump'
$drill = 'trade-restore-drill-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
docker run -d --name $drill --tmpfs /var/lib/postgresql/data `
  -e POSTGRES_PASSWORD=drill-only -e POSTGRES_USER=trade_user `
  -e POSTGRES_DB=trade_platform postgres:17-alpine
if ($LASTEXITCODE -ne 0) { throw 'Could not start the drill database.' }

$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    docker exec $drill pg_isready -h 127.0.0.1 -U trade_user -d trade_platform
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw 'The drill database did not become ready.' }
docker cp $dump "${drill}:/tmp/db.dump"
if ($LASTEXITCODE -ne 0) { throw 'Could not copy the backup.' }
docker exec $drill pg_restore --exit-on-error --single-transaction --no-owner `
  -U trade_user -d trade_platform /tmp/db.dump
if ($LASTEXITCODE -ne 0) { throw 'Restore failed. Inspect the output before proceeding.' }
docker exec $drill psql -U trade_user -d trade_platform -At -v ON_ERROR_STOP=1 -c "SELECT 'packing_rows='||(SELECT count(*) FROM t_packing_source_row)||' invoice_rows='||(SELECT count(*) FROM t_invoice_source_row)||' deadline_permits='||(SELECT count(*) FROM t_deadline_permit)||' registrations='||(SELECT count(*) FROM t_export_registration)||' users='||(SELECT count(*) FROM m_user);"
if ($LASTEXITCODE -ne 0) { throw 'Could not check restored row counts.' }
```

将结果与同一备份的 `manifest.txt` 对比。确认完成并记下恢复时间后，用 `docker rm -f $drill` 删除这一个临时容器。恢复成功还可以在隔离应用中抽查原附件能否打开。

## 发生误删或数据库故障时

1. 暂停业务写入，记下故障时间、最后成功备份时间和已知受影响的记录。如果正式库仍可读取，先生成一份故障现场备份。
2. 选定恢复点。把选中的备份恢复到新机或隔离环境，核对账号、主要数据件数、附件和应用版本。数据误删时，先判断能否仅补回受影响的记录。整库恢复还会影响恢复点之后的录入，需明确处置方式。
3. 需要换库时优先保留旧数据库，按[正式搬迁手册](WINDOWS-RELEASE.md)切换。若只能使用原机器，请由维护人员先确认隔离恢复、停机时段和适配的应用镜像，再决定如何替换。保留原数据卷和故障时备份，直到验收和数据核对完成。

