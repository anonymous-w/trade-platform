# XServer VPS 正式部署与迁移手册

本手册说明如何把公司电脑上运行的系统，连同原有账号、业务记录和导入的 Excel，一起迁到 XServer VPS（2GB 套餐），然后用 `https://platform.shinniko.com` 访问。示例 IP `203.0.113.10` 要换成 VPS 的实际 IP。

**整体顺序：** 签约 → DNS 加 A 记录 → 初始化服务器 → 发布程序 → 切换日迁移数据 → 公司电脑注册每日备份拉取。

## 0. 结构

| 位置 | 内容 |
|---|---|
| VPS `/opt/trade-platform/` | `compose.vps.yml`、`Caddyfile`、`vps.sh`、私有配置 `.env.vps`（数据库密码，不外传） |
| VPS `/opt/trade-platform/backups/` | 每天 12:30 自动备份。保留最近 30 份，另外保留最近 12 个月里每月的第一份 |
| 公司电脑 `D:\platform\trade-platform-vps-backups\` | 每天 13:00 从 VPS 拉回的备份副本，保留规则与 VPS 相同，日志在 `pull.log` |
| 公司电脑 `scripts\vps-remote.ps1` | 构建并发布新版本、首次迁移、拉取备份、查看服务器状态 |

VPS 上运行 4 个容器：数据库、后端、前端，以及负责 HTTPS 证书的 Caddy 网关。只对外开放 22、80、443 三个端口。程序镜像在公司电脑上构建后再上传，服务器上不做编译。

2026-11-26 在 2GB 内存的模拟环境中实测：
- 平时总共约 0.9GB。
- 按导入上限（9,900 行）预览一个工作簿，后端峰值 740MB。
- 两个人同时导入上限大小的文件、另一个人导入普通文件，后端峰值 1,023MB。后端的内存上限是 1,280MB，没有出现内存不足，swap 也没有用到。

## 1. 签约 XServer VPS

1. 套餐选 **2GB**，OS 选 **Ubuntu 24.04**。不要选应用镜像。
2. 登录认证选 **SSH Key**，选择"自己的公钥"。这台电脑上已经有一对密钥，用下面的命令显示公钥，把显示出来的一整行粘贴到面板：

   ```powershell
   Get-Content $HOME\.ssh\id_ed25519.pub
   ```

   私钥是 `id_ed25519`（没有 `.pub` 后缀），不要发给任何人，也不要粘贴到任何地方。
3. 在面板的「パケットフィルター」里只允许 **SSH(22)、Web(80/443)**。
4. 记下 VPS 的 IPv4 地址。

## 2. DNS：只加一条 A 记录

在 **XServerビジネス → サーバーパネル → ドメイン → DNSレコード設定**（选 `shinniko.com`）中添加：

| 主机名 | 类型 | 内容 | TTL |
|---|---|---|---|
| `platform` | A | VPS 的 IP | 3600 |

不要动现有的 `@`、`www`、`*`、MX、TXT 记录和名称服务器，官网和邮件不受影响。单独添加的 `platform` 记录优先于 `*` 通配记录。如果之前已经有 `platform` 记录，先确认它没有别的用途，再修改。

生效后（一般几分钟到 1 小时），在 PowerShell 中确认：

```powershell
Resolve-DnsName platform.shinniko.com -Type A
```

显示的 IP 是 VPS 的 IP，才能进行第 5 步。HTTPS 证书要等 DNS 生效后才能申请。

## 3. 初始化服务器（只做一次）

在公司电脑的项目目录执行：

```powershell
scp scripts\vps-setup.sh root@203.0.113.10:
ssh root@203.0.113.10 "bash vps-setup.sh platform.shinniko.com"
```

第一次连接时会询问 `Are you sure you want to continue connecting`，输入 `yes`。脚本会完成以下工作：
- 系统更新，时区设为日本。
- 开启自动安全更新，但不自动重启。
- 添加 2GB swap。
- 安装 Docker。
- 防火墙只开放 22、80、443。
- 创建 `deploy` 用户，使用和 root 相同的密钥。
- 关闭密码登录。
- 创建 `/opt/trade-platform` 和随机的数据库密码。
- 设置每天 12:30 的备份任务。

脚本可以重复执行。如果看到 `WARNING: ... password login stays enabled`，说明签约时没有登记 SSH 密钥。先在面板登记密钥，再执行一次脚本。

确认 deploy 用户能登录：

```powershell
ssh deploy@203.0.113.10 "docker ps"
```

## 4. 发布程序

```powershell
powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action release -Server deploy@203.0.113.10
```

这条命令会依次构建后端和前端镜像（几分钟），打包压缩（约 180MB）后上传，并在 VPS 上导入。`-Server` 只需要第一次填写，之后会记住。首次发布只导入程序，不会启动，数据要在第 5 步迁移。

## 5. 切换日：迁移数据（约 30 分钟）

1. **通知所有人暂停录入**，并记下开始时间。
2. 在公司电脑上做最后一次备份，然后停止旧系统，防止切换后仍有人在旧地址录入：

   ```powershell
   .\08-backup.cmd
   .\06-stop.cmd
   ```

3. 把最新的备份迁到 VPS。脚本会先在本机校验备份，再上传恢复，并核对各类数据的条数：

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action migrate
   ```

   默认使用 `D:\platform\trade-platform-backups` 里最新的备份，也可以用 `-From <备份文件夹>` 指定。VPS 数据库不是空的时候，脚本会拒绝执行，防止覆盖已有数据。
4. 用浏览器打开 `https://platform.shinniko.com`，用原来的账号登录。检查一览、详细、检索、CSV 输出和 Excel 预览是否正常。
5. 注册每日备份拉取任务，然后马上手动拉一次，确认能拉回：

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action tasks
   powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action pull
   ```

6. 在「タスク スケジューラ」里**禁用**旧系统的 `TradePlatformDailyBackup` 和 `TradePlatformPublicUrl`。旧系统已经停止，这两个任务以后每天都会失败。
7. 通知大家使用新地址。新地址需要重新登录一次。

**回退：** 如果新地址有问题，可以在公司电脑上执行 `03-start.cmd`，恢复使用旧系统。切换后至少一个月内，不要删除公司电脑上的 Docker 数据和旧备份。

## 6. 日常运维

| 内容 | 方法 |
|---|---|
| 查看状态 | `scripts\vps-remote.ps1 -Action status`：版本、容器、内存、磁盘、最近 3 次备份 |
| 备份 | VPS 每天 12:30 自动备份。如果一天以上没有成功的备份，系统会在通知中提醒管理员 |
| 异地副本 | 公司电脑每天 13:00 拉取；电脑当时关机的话，开机后补做。会校验 SHA-256，坏的备份不会保存。最新备份超过 26 小时时，任务记为失败，并写入 `pull.log`。拉取成功会记录到 VPS 上，连续 3 天没有拉取成功时，系统通知管理员（周末关机属于正常） |
| 手动备份 | `ssh deploy@<IP> /opt/trade-platform/vps.sh backup` |
| 清理旧备份 | 不需要手动清理。每次备份或拉取后，自动删除超出保留范围的备份（每份约 1MB） |
| 服务器重启 | 容器会自动启动。自动安全更新不会自动重启服务器，内核更新后，在没人使用的时候从面板重启即可 |

建议每 3 个月做一次恢复演练：把一份拉回的备份恢复到测试环境，确认能打开。

## 7. 更新版本与回滚

```powershell
powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action release
```

更新时会先备份，然后导入新版本并切换，同时保留上一个版本，更新期间约 1 分钟不能访问。出问题时：

```powershell
ssh deploy@<IP> /opt/trade-platform/vps.sh rollback
```

回滚只切换程序。如果新版本修改了数据库结构，旧程序可能启动不了。这时用更新前自动做的那份备份恢复：

```powershell
ssh -t deploy@<IP> /opt/trade-platform/vps.sh restore /opt/trade-platform/backups/<YYYYMMDD-HHMMSS>
```

恢复会把**全部数据**替换为那份备份，需要输入 `RESTORE` 确认。执行前会自动再做一份安全备份。

## 8. VPS 损坏或需要换服务器时

1. 签约一台新 VPS，做第 1 步和第 3 步，再把第 2 步的 A 记录改成新 IP。
2. 发布程序（第 4 步，加 `-Server deploy@<新IP>`）。
3. 用公司电脑上拉回的备份迁移：

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\vps-remote.ps1 -Action migrate -From D:\platform\trade-platform-vps-backups
   ```

最多会丢失最近一次备份之后录入的数据，最长约一天。

## 9. 安全

- `.env.vps`、私钥 `id_ed25519`、备份文件夹里都有密码或业务数据，不要发到聊天、邮件或代码仓库。
- 服务器只接受密钥登录。电脑更换或丢失时，在面板和 VPS 的 `~/.ssh/authorized_keys` 中删除旧公钥，再登记新公钥。
- 数据库、后端和前端都不直接对外开放端口，只有 Caddy 监听 80/443。`/actuator` 一律返回 404。
