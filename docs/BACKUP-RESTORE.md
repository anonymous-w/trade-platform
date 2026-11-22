# 数据备份与恢复

## 自动备份

- Windows 计划任务 **TradePlatformDailyBackup** 每天 12:30 执行 `scripts\lab.ps1 -Action backup`；电脑当时关机或休眠时，下次开机后自动补跑。
- 也可以手动双击 `08-backup.cmd`。
- 备份位置：`D:\platform\trade-platform-backups\<日期-时间>\`（项目文件夹之外）。Docker 的数据库实际存放在 C 盘，备份放在 D 盘，任一块硬盘损坏都还有另一份。
- 每份备份包含：
  - `database.dump`：PostgreSQL 完整备份（`pg_dump -Fc`，生成后已用 `pg_restore -l` 校验可读）
  - `manifest.txt`：SHA-256、大小、主要表的行数
- 三种 Excel 导入的原文件保存在数据库中，所以 `database.dump` 就是系统的全部数据。2026-11-22 之前的备份里还有一个空的 `documents\` 文件夹，可以忽略。
- 只保留最新 14 份，更早的自动删除。运行记录见 `backup.log`（`OK` / `FAILED`）。
- Docker Desktop 未启动或系统未运行时备份会失败，并在 `backup.log` 记录 `FAILED`。建议偶尔看一眼。
- 想改变保存位置：设置环境变量 `TRADE_BACKUP_DIR`。
- 第二份备份：在 `.env.lab` 写 `BACKUP_COPY_DIR=<NAS 或另一台电脑的共享文件夹>`，每次备份后会复制过去并核对校验值，同样保留最新 14 份。复制失败记为 `FAILED`，任务结果也是失败。
- 新电脑上用 `10-register-tasks.cmd` 登记这个计划任务。
- 整个系统搬到另一台电脑：见 `Windows启动说明.md` 第 3A 节（`09-migrate-from-backup.cmd`，账号密码保持不变）。

## 恢复演练（不影响正式数据）

2026-11-20 已用临时容器验证：备份可完整恢复，行数与 manifest 一致。需要再次确认时：

```powershell
$dump='D:\platform\trade-platform-backups\<日期-时间>\database.dump'
docker run -d --name restore-drill -e POSTGRES_PASSWORD=drill -e POSTGRES_USER=trade_user -e POSTGRES_DB=trade_platform postgres:17-alpine
docker cp $dump restore-drill:/tmp/db.dump
docker exec restore-drill pg_restore --exit-on-error --single-transaction --no-owner -U trade_user -d trade_platform /tmp/db.dump
docker exec restore-drill psql -U trade_user -d trade_platform -c "SELECT count(*) FROM t_packing_source_row"
docker rm -f restore-drill
```

## 恢复到正式环境（会覆盖当前数据，务必先确认）

只在数据确实损坏或误删时使用。**先手动再做一次备份**（`08-backup.cmd`），以便需要时回到恢复前的状态。

```powershell
cd D:\platform\trade-platform-windows
$dump='D:\platform\trade-platform-backups\<日期-时间>\database.dump'
$compose='docker compose --env-file .env.lab -p trade-lab -f deploy/compose.lab.yml'
Invoke-Expression "$compose stop frontend backend"
docker cp $dump trade-lab-db-1:/tmp/restore.dump
docker exec trade-lab-db-1 dropdb -U trade_user trade_platform
docker exec trade-lab-db-1 createdb -U trade_user trade_platform
docker exec trade-lab-db-1 pg_restore --exit-on-error --single-transaction --no-owner -U trade_user -d trade_platform /tmp/restore.dump
docker exec trade-lab-db-1 rm -f /tmp/restore.dump
Invoke-Expression "$compose up -d backend frontend"
```

