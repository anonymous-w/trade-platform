# Windows 正式上线与搬迁手册

适用于把当前系统连同原账号、业务记录和 Excel 附件搬到另一台 Windows 电脑，再通过固定 HTTPS 域名开放访问。示例使用 `C:\trade-platform-windows` 和 `trade.example.com`，实际操作时换成自己的路径和域名。旧机、新机的命令都在对应电脑上执行。

**最重要的顺序：先准备新机 → 停旧机写入 → 备份并校验 → 新机恢复和验收 → 启用固定域名 → 开放写入。** 新机要接收旧数据时，首次启动用 `09-migrate-from-backup.cmd`。

确认新机、域名、异机备份和告警方式前，可以先按第 1 节准备或在隔离环境演练。正式切换用第 2–6 节。遇到错误先看第 7 节。

## 1. 维护窗口前准备

| 要准备的东西 | 怎么确认 |
|---|---|
| 新 Windows 主机 | 硬件虚拟化和 WSL 2 可用。安装 Docker Desktop，使用 Linux containers。建议至少 8 GB 内存，并留出构建镜像、存储数据和备份需要的空间。 |
| Windows 登录账号 | 登录该账号后启动 Docker Desktop。后续用同一个 Windows 账号注册备份计划任务，并确认它能写入备份共享。 |
| 正式域名及管理权限 | 确认主域名和 DNS 管理人。建议为系统分配独立子域名，如 `trade.example.com`。旧入口与新入口尽量分开，便于回退。 |
| 数据和应用账号 | 先保留一份已校验的旧机备份。准备一个可用的旧管理员账号和一个普通账号。搬迁后继续用原账号密码。 |
| 异机备份和告警 | 明确 NAS 或另一台机器的专用共享目录、保留周期、负责人，以及接收站点故障和备份缺报提醒的方式。 |
| 变更负责人 | 记录维护开始时间、决定是否开放写入的人、何时触发回退、可接受的数据损失和恢复时长。 |

传输业务备份时，使用获准的加密介质或受限共享。将代码和数据分开传输；备份包含真实业务文件和账号信息。

### 1.1 检查 Docker 和磁盘

在新机打开 **Windows PowerShell**，执行：

```powershell
wsl --status
docker version
docker compose version
docker info --format '{{.OSType}}'
Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free
```

预期 `docker version` 有 **Server** 一栏，最后的 Docker 命令输出 `linux`。如果提示找不到 Docker，先安装或重新打开 PowerShell；如果提示连接引擎失败，先打开 Docker Desktop，等引擎就绪后重试。若虚拟化或 WSL 2 无法启用，请由 Windows 管理员检查。打开 Docker Desktop 的 **Settings → General → Start Docker Desktop when you sign in to your computer**，并将 Windows 接通电源时的睡眠设为“从不”。[Docker 安装说明](https://docs.docker.com/desktop/setup/install/windows-install/) · [Docker Desktop 设置](https://docs.docker.com/desktop/settings-and-maintenance/settings/)

### 1.2 放置发布代码并预构建

1. 在新机把已验收的发布代码完整放到 `C:\trade-platform-windows`。根目录应直接有 `01-initialize.cmd`、`09-migrate-from-backup.cmd`、`backend`、`frontend`、`deploy`、`scripts`。保留两个应用目录中的隐藏构建配置文件。
2. 确认发布包对应已验收的源码和镜像。使用 Git 打包时，先核对批准的提交已包含这次候选改动；`git archive HEAD` 仅包含当前提交。代码包应排除旧机 `.env.lab`、`lab-login.txt`、`access-url.txt`、备份和本地 QA 资料。
3. 在**新机**双击 `01-initialize.cmd`，创建本机 `.env.lab`。保留生成的 `DB_PASSWORD`、`ADMIN_USER` 和 `ADMIN_PASSWORD`，确认 `COOKIE_SECURE=false`。本机验收前先不填域名和隧道令牌。在文件末尾加入如 `IMAGE_TAG=release-20261125` 的唯一标签，标签与发布记录一致。
4. 如果需要缩短维护时间，可提前构建，下面的命令只生成镜像：

```powershell
Set-Location 'C:\trade-platform-windows'
docker compose --env-file .env.lab -p trade-lab -f deploy/compose.lab.yml config --quiet
docker compose --env-file .env.lab -p trade-lab -f deploy/compose.lab.yml build backend
docker compose --env-file .env.lab -p trade-lab -f deploy/compose.lab.yml build frontend
```

预期配置校验无报错，两个镜像构建完成。首次构建需要联网下载软件包。把实际镜像标签、ID 和发布代码版本记入发布记录。等到正式恢复时，`09` 会再次调用构建并使用已有缓存。此阶段不要双击 `03-start.cmd`，也不要执行 `up` 启动后端，否则新数据库会被提前初始化。

如果新机 `8088` 已被占用，先确认占用者，再把新机 `.env.lab` 的 `WEB_PORT` 改成如 `8089`。后面所有本机访问命令跟着换端口。Cloudflare 的容器内地址保持 `http://frontend:8081`。

## 2. 旧机停止写入，生成最终备份

1. 告知使用者保存手头工作并退出，约定恢复服务时间。记录旧入口、运行容器及镜像 ID。在旧机运行 `07-status.cmd` 或执行：

```powershell
docker ps --filter 'label=com.docker.compose.project=trade-lab'
docker inspect trade-lab-backend-1 trade-lab-frontend-1 --format '{{.Name}} {{.Image}}'
```

2. 核对上面确实是旧机要搬迁的项目。在维护窗口停止旧机的入口和应用容器，保留数据库运行。以下名称适用于默认 `trade-lab` 项目。旧机若是纯本机模式，没有 `trade-lab-tunnel-1`，跳过第一条即可。

```powershell
docker stop trade-lab-tunnel-1
docker stop trade-lab-frontend-1 trade-lab-backend-1
docker ps --filter 'label=com.docker.compose.project=trade-lab'
```

预期旧机数据库容器仍运行，后端、前端和隧道均已停止。这时双击旧机 **`08-backup.cmd`**。等它结束并记下成功生成的目录，例如 `D:\platform\trade-platform-backups\20261125-151453`。在其他安装位置，默认备份根目录是项目文件夹旁的 `trade-platform-backups`，也可以从脚本输出确认。

3. 打开刚生成的目录，应同时存在 `database.dump` 和 `manifest.txt`。确认备份时间是本次维护窗口，`backup.log` 有对应 `OK`。若另有 `FAILED`，先读同轮的错误，区分本地备份失败、第二份复制失败和心跳失败。本地文件和校验值均正确时才可用于迁移。
4. 把整个备份目录通过获准的方式复制到新机。**旧机的数据库、应用容器和镜像都保留，旧机应用保持停止。** 这样，新机正式开放写入前可以直接用旧库回退。

## 3. 新机恢复并验收本机入口

1. 把刚复制的一份备份放到如下位置。只留本次要恢复的一份，避免脚本按日期选到其他备份。

```text
C:\trade-platform-windows\
  09-migrate-from-backup.cmd
  migration-backup\
    20261125-151453\
      database.dump
      manifest.txt
```

2. 在新机从 PowerShell 比对文件哈希。把示例日期换成实际目录名：

```powershell
Set-Location 'C:\trade-platform-windows'
$backup = '.\migration-backup\20261125-151453'
$actual = (Get-FileHash -LiteralPath (Join-Path $backup 'database.dump') -Algorithm SHA256).Hash
$record = Get-Content -LiteralPath (Join-Path $backup 'manifest.txt') |
    Where-Object { $_ -match '^database_sha256=' } | Select-Object -First 1
$expected = $record -replace '^database_sha256=', ''
if ($actual -notmatch '^[0-9a-f]{64}$' -or $actual -ne $expected) {
    throw 'Backup checksum mismatch. Copy it again.'
}
'Backup checksum matched.'
```

3. 双击新机 **`09-migrate-from-backup.cmd`**。脚本会检查哈希和数据库是否为空，构建镜像，恢复数据，核对记录件数，并等待应用启动和 Flyway 迁移完成。预期看到 `Migrated:`、各类数据件数和本机访问地址。恢复后如果屏幕显示错误，保留窗口，按第 7 节检查；重复运行 `09` 会遇到非空库保护。
4. 核查新机服务及数据库版本：

```powershell
Set-Location 'C:\trade-platform-windows'
docker compose --env-file .env.lab -p trade-lab -f deploy/compose.lab.yml ps
curl.exe -sS http://127.0.0.1:8088/healthz
docker exec trade-lab-db-1 psql -U trade_user -d trade_platform -At -c 'SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank DESC LIMIT 1'
```

预期 `db`、`backend`、`frontend` 为 `healthy`，`/healthz` 的状态为 `UP`，本次候选的迁移版本为 `17`。打开 `http://localhost:8088`，分别用原管理员和普通账号登录。抽查记录总量、日期、金额，确认能下载原附件。出错时保留新机数据库，按第 7 节排查。

## 4. 在新机接入固定外网域名

1. 由域名管理人在 Cloudflare 确认 DNS 区域已启用。选一个获准且未用于其他服务的子域名。进入 **Networking → Tunnels** 新建受管理的 Tunnel。保存后，在该 Tunnel 的 **Routes → Add route → Published application** 设置子域名和域名。**Service URL 填 `http://frontend:8081`**。这是 tunnel 容器到 frontend 容器的地址。检查 DNS 记录已创建，并为该主机名配置 HTTP 到 HTTPS 跳转。[Cloudflare 配置步骤](https://developers.cloudflare.com/tunnel/get-started/)
2. 复制该 Tunnel 的连接令牌，只保存到新机项目目录下现有的 `.env.lab`。用记事本打开时确认文件仍叫 `.env.lab`，没有另存为 `.env.lab.txt`。保留其他配置，添加两行。用自己的主机名替换示例，不写协议、端口或路径；用实际令牌替换占位值，不加引号：

```dotenv
PUBLIC_HOSTNAME=trade.example.com
TUNNEL_TOKEN=REPLACE_WITH_THE_ACTUAL_TUNNEL_TOKEN
```

3. 双击 **`04-enable-public-link.cmd`**。脚本将启用 Secure Cookie、启动隧道，并把配置的固定网址写入 `access-url.txt`。脚本显示网址只是本地配置已读取。随后要在 Cloudflare 确认 Tunnel 状态为 **Healthy**，并实际访问外部网址。
4. 用手机流量或另一网络检查 HTTPS 域名，确认域名和证书匹配。PowerShell 检查命令如下，先换成真实域名：

```powershell
$site = 'trade.example.com'
Resolve-DnsName $site
curl.exe -sS -o NUL -w '%{http_code}\n' "http://$site/"
curl.exe -sS "https://$site/healthz"
curl.exe -sS -o NUL -w '%{http_code}\n' "https://$site/api/business-exports"
```

预期 HTTP 返回跳转状态（如 301 或 308），HTTPS 健康端点返回 `UP`，未登录业务接口返回 `401`。如果还配置了 Cloudflare Access 并先看到 Access 登录页，先完成 Access 登录，再核对应用自身的访问控制；监控也需要经过授权的访问方式。开启公网模式后，即使坐在新机前，也通过固定 HTTPS 域名登录。

当前隧道配置使用 HTTP/2，需由公司网络允许 Cloudflare **出站 TCP 7844**。无需在路由器上开放应用、数据库或 Docker 端口。域名控制台和通用日志截图中可能有令牌、账号或业务信息，发给协助人员前先遮盖。[Cloudflare 防火墙要求](https://developers.cloudflare.com/tunnel/configuration/)

## 5. 备份、告警和重启演练

1. 在新机用运行 Docker Desktop 的同一 Windows 账号确认 NAS 或异机共享可写，再将实际目录填入 `.env.lab`。示例中的开头是两个反斜杠。优先用 UNC 路径，计划任务常看不到手动映射的盘符。

```dotenv
BACKUP_COPY_DIR=\\NAS-SERVER\Share\trade-platform-backups
```

2. 如果已选定外部心跳服务，将其私有 HTTPS POST 地址填入 `BACKUP_HEARTBEAT_URL`。按主机时区给每日 **12:30** 的任务设置缺报提醒。站点告警单独从另一台主机或托管服务检查 `https://你的域名/healthz`，预期 HTTP 200 且状态为 `UP`。心跳 URL 也按密钥保管。
3. 双击新机 `10-register-tasks.cmd`，再双击 `08-backup.cmd` 手动验证一轮。看 `07-status.cmd` 和 `backup.log`，应有 `OK`；设置了异机目录时还应有 `COPY OK`。在接收端确认同名目录有两个文件。将本地和副本的 SHA-256 与同一 `manifest.txt` 对照，从副本做一次隔离恢复，并在监控服务确认收到了心跳。备份缺报和站点故障都应演练一次，由负责人确认收到告警。[备份与恢复](BACKUP-RESTORE.md)
4. 检查计划任务确实能执行。打开 **任务计划程序 → 任务计划程序库 → TradePlatformDailyBackup → 运行**，等待完成，然后在 PowerShell 查看结果：

```powershell
Get-ScheduledTask -TaskName 'TradePlatform*' | Get-ScheduledTaskInfo |
    Select-Object TaskName,LastRunTime,LastTaskResult,NextRunTime
```

预期 `TradePlatformDailyBackup` 最近结果为 `0`，`backup.log` 更新并有本轮结果。计划任务按 Windows 本机时区运行，设置的账号需要有 Docker 及备份目录权限。登录后刷新的任务名是 `TradePlatformPublicUrl`。

5. 在业务放行前重启新机。用值守账号登录 Windows，等 Docker Desktop 自启动；查看 `07-status.cmd`、固定 HTTPS 域名和 `/healthz`，再手动运行一次计划任务。记下恢复用时和负责人员。Docker Desktop 的自动启动目前以 Windows 登录为条件。若要求断电恢复后无人登录也要自动服务，应使用开机即启动的容器运行环境，再实际演练。

## 6. 开放写入与回退

开放前由两类账号验收一次：管理员登录、退出和改密；普通账号只能使用获准的功能；三类 Excel 以获准的样本做预览与查重；查询、原文件下载、CSV 导出、期限和通知正常。需要测试实际保存时优先在演练环境做，避免把试验记录留在正式库。验收通过后记录新域名、首次可写时间、发布镜像 ID、最终备份路径和负责人，再通知用户用新网址。旧机继续保留且停止应用。

| 回退时机 | 操作 |
|---|---|
| 新机尚未接受业务写入 | 先在新机运行 `06-stop.cmd` 关闭应用和隧道。到旧机恢复原容器，验证旧入口和账号，再解除旧机写入暂停。 |
| 新机已有业务写入 | 先关闭新机入口和应用，保持数据库运行，生成一份新机备份。列出切换后写入，由业务负责人决定补录、合并或恢复时间点，再切回旧机。 |
| 两边都已有人录入 | 同时暂停两边的应用写入，分别备份并记录时间。逐笔核对后决定在一处合并。 |

旧机切回时，按第 2 节记录确认原容器还在。用 Docker 启动原容器，保留原镜像和当时的数据库版本：

```powershell
# 在旧机执行。数据库如果仍运行，可以跳过第一条。
docker start trade-lab-db-1
docker exec trade-lab-db-1 pg_isready -U trade_user -d trade_platform
docker start trade-lab-backend-1 trade-lab-frontend-1
curl.exe -sS http://127.0.0.1:8088/actuator/health
# 看到 UP 后，旧机原本有隧道才执行下一条。
docker start trade-lab-tunnel-1
```

旧机若用的是临时隧道，重启后可能获得新链接。在旧机项目根目录执行下面的命令，确认新生成的地址，再通知使用者。**不要用新版目录的 `03-start.cmd` 作为旧机回退命令**，因为它会重新构建应用并可能升级旧数据库。

```powershell
& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File .\scripts\lab.ps1 -Action url
```

回退后保留故障现场和新机备份，确认后续数据处置，再决定何时清理。单机原地恢复见[备份与恢复](BACKUP-RESTORE.md)。

## 7. 遇到问题时先查哪里

| 现象 | 先做什么 |
|---|---|
| Docker 命令找不到或 Engine 连接失败 | 启动 Docker Desktop，确认 Linux containers；重新运行第 1 节的检查。 |
| 构建下载失败或出现 403 | 从日志确认是哪一个镜像或依赖仓库，检查代理、DNS 和公司网络许可。修好后再运行构建。 |
| `Database is not empty` | 确认是新机并且已选对 `trade-lab` 项目。可能是曾运行过 `03`，也可能是上次恢复已完成但应用启动失败。先看 Flyway 版本和容器日志。保留数据卷，禁止用 `down -v` 解决。 |
| `Backup checksum mismatch` 或记录数不符 | 确认两文件来自同一份备份。文件不一致则从旧机重新复制；仍不符时，在旧机停止写入的状态下重新生成备份。 |
| 本机首页能打开，`/healthz` 返回 502/503 或不是 `UP` | 先看 Docker 中 backend 和 db 是否 healthy，再看后端日志。重点查数据库连接、Flyway 或镜像标签。 |
| Cloudflare 错误 1033 | Tunnel 没有健康的连接器。查隧道容器和 Cloudflare 状态，确认令牌属于该 Tunnel，网络放行出站 TCP 7844。 |
| Cloudflare 502 | Tunnel 已连上时，查本机 `/healthz` 和 frontend 状态，再核对 Cloudflare 路由的 Service URL 是否为 `http://frontend:8081`。 |
| 域名打不开、证书错误或跳转循环 | 检查是否选对 Cloudflare 区域、子域名是否解析到正确路由、边缘证书是否生效。先验证单一 HTTP→HTTPS 跳转规则。 |
| 启用外网后 localhost 登录失败 | 从固定 HTTPS 地址登录。若要继续本机验收，可在维护窗口运行 `05-local-only.cmd` 关闭隧道并恢复 HTTP 登录。 |
| 备份有 `OK`、没有 `COPY OK` 或监控告警 | 看本轮日志和计划任务结果。分别检查 UNC 路径、任务账号写权限、接收端空间、私有心跳 URL。保留本地备份。 |

如果需要查看日志，在对应电脑执行：

```powershell
docker ps -a --filter 'label=com.docker.compose.project=trade-lab'
docker logs --tail 80 trade-lab-backend-1
docker logs --tail 80 trade-lab-frontend-1
docker logs --tail 80 trade-lab-tunnel-1
```

报障时记录电脑是旧机还是新机、执行到哪一步、错误原文、相关时间、容器状态和备份目录时间。只提供已遮盖密钥、账号和业务内容的日志。[Cloudflare 故障说明](https://developers.cloudflare.com/tunnel/troubleshooting/)
