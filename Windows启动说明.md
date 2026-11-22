# 在 Windows 电脑上运行

本包包含当前完整业务代码、数据库迁移、通知中心、期限管理表导入，以及 Windows PowerShell 启动/迁移脚本。无需在 Windows 另外安装 Java、Maven、Node.js、PostgreSQL 或 Python；首次构建需要联网下载 Docker 镜像和依赖。

## 1. 准备电脑

- 安装 Docker Desktop for Windows，按安装向导启用 WSL 2 和虚拟化，必要时重启。
- 官方安装说明：https://docs.docker.com/desktop/setup/install/windows-install/
- 使用 Linux containers 模式，打开 Docker Desktop，等待引擎正常运行。
- 建议电脑至少 8 GB 内存，并有约 15 GB 以上空闲空间供镜像和构建缓存使用。
- 为长期演示连接电源，设置通电时不睡眠。锁屏可以，睡眠/断网/退出 Docker 会中断访问。
- 如果需要重启电脑后自动恢复，启用 Docker Desktop 登录时启动。Windows 尚未登录或 Docker 尚未启动时，网站不会自动可用。

### 当作服务器长期运行时（建议全部完成）

| 项目 | 做法 |
|---|---|
| 专机专用 | 不作为日常办公电脑，避免被关机、重启或安装软件 |
| 不睡眠 | 设置 → 系统 → 电源：接通电源时「从不」睡眠 |
| 自动恢复 | Docker Desktop 设置中勾选登录时启动；Windows 更新设定「使用时段」，避免工作时间自动重启 |
| 重启后的登录 | Docker Desktop 必须有人登录 Windows 后才会启动。重启后需要有人登录一次（可以随后锁屏） |
| 硬盘加密 | 启用 BitLocker，防止电脑丢失时数据外泄 |
| 网络与电源 | 使用有线网络；有条件时接 UPS（不间断电源） |
| Docker 许可 | 员工 250 人以上或年收入 1,000 万美元以上的公司，Docker Desktop 需要付费订阅，请事先确认 |
| 公司规定 | 在公司电脑上运行对外服务和 Cloudflare 隧道，请先取得 IT 负责人同意 |

## 2. 放置代码

把代码放到 `C:\trade-platform-windows`。打开后应直接看到 `01-initialize.cmd`、`backend`、`frontend` 等文件，而不是再套一层同名文件夹。

```text
C:\trade-platform-windows\
  01-initialize.cmd
  03-start.cmd
  ...
  backend\
  frontend\
  deploy\compose.lab.yml
  scripts\lab.ps1
```

代码不含密码和业务数据。业务数据只通过备份文件夹转移（见第 3 节），备份是真实业务数据，不能上传 GitHub 或经过公开网盘。

## 3. 第一次启动

### 3A. 从正在使用的电脑搬迁（保留全部账号、密码和数据）

用于把正在使用的系统整体搬到另一台电脑。**所有用户账号和密码保持不变**，大家照常登录。

**旧电脑：**

1. 通知用户暂停录入，然后双击 `08-backup.cmd` 做一次最新备份。
2. 把备份文件夹 `D:\platform\trade-platform-backups\<日期-时间>\`（内含 `database.dump`、`documents`、`manifest.txt`）用可信方式复制到新电脑。
3. 新电脑确认正常前，旧电脑不要删除任何东西，可随时切回。

**新电脑：**

1. 按第 1 节准备电脑，并按第 2 节放置代码。
2. 在代码根目录新建文件夹 `migration-backup`，把整个备份文件夹放进去：
   ```text
   C:\trade-platform-windows\migration-backup\20261122-123002\database.dump
   C:\trade-platform-windows\migration-backup\20261122-123002\documents\
   C:\trade-platform-windows\migration-backup\20261122-123002\manifest.txt
   ```
3. 双击 `01-initialize.cmd`（生成本机设置文件）。
4. 双击 `09-migrate-from-backup.cmd`。脚本会核对备份校验值，构建应用、恢复数据库和附件，并核对各类数据件数与备份一致后才启动。首次构建需要较长时间。
5. 浏览器打开 http://localhost:8088，用**原来的账号和密码**登录，确认数据。
6. 双击 `10-register-tasks.cmd`，登记每日自动备份和登录后自动记录外部链接这两个计划任务。
7. 需要外部访问时，双击 `04-enable-public-link.cmd`，把新的链接通知给用户。
8. 新电脑运行正常后，旧电脑执行 `06-stop.cmd` 停止。两台电脑不要同时供人使用，否则数据会分叉。

脚本只接受空数据库：如果新电脑已经启动过系统，搬迁会被拒绝，以保护已有数据。此时不要删除数据卷，请联系协助处理。

### 3B. 全新的空系统

1. 双击 `01-initialize.cmd`。它会生成 `.env.lab` 和 `lab-login.txt`（随机生成的管理员密码）。
2. 双击 `03-start.cmd`。首次下载和构建可能花费较长时间。
3. 浏览器打开 **http://localhost:8088**，用户名 **lab_admin**，密码见 **lab-login.txt**。登录后在システム管理中为每位使用者建立个人账号。

注意：要搬入现有数据时不要先运行 03，否则数据库会初始化成空系统，之后搬迁会被拒绝。

## 4. 每次启动、关闭和检查

| 文件 | 作用 |
|---|---|
| `03-start.cmd` | 构建或更新本机镜像并启动，保留现有数据库。未改代码时会复用缓存 |
| `04-enable-public-link.cmd` | 开启 Cloudflare 免费临时 HTTPS 外部链接；首次运行需要下载官方隧道镜像 |
| `05-local-only.cmd` | 关闭外部访问，并恢复本机 HTTP 登录 |
| `06-stop.cmd` | 关闭演示容器，保留数据库和附件 |
| `07-status.cmd` | 查看容器状态、当前访问地址和最近的备份结果 |
| `08-backup.cmd` | 立即备份一次 |
| `09-migrate-from-backup.cmd` | 从备份搬迁整个系统（只用于新电脑，见 3A） |
| `10-register-tasks.cmd` | 登记计划任务：每天 12:30 自动备份；登录 3 分钟后把当前外部链接写入 access-url.txt |

所有脚本只管理 `trade-lab` 项目及其数据卷。不要执行 `down -v` 或在 Docker Desktop 删除数据卷。

## 5. 外部访问（其他电脑、手机）

确认本机运行正常后，双击 **04-enable-public-link.cmd**。等待显示 `https://……trycloudflare.com`，最新地址也保存在 **access-url.txt**。

把链接通知给使用者，每人用自己的个人账号登录（在システム管理中建立）。lab-login.txt 中的 lab_admin 是应用管理员，可以查看全部业务数据和管理账号，只给系统管理员使用；不要分享 .env.lab 或备份文件。

开启外部模式后，会启用 Secure 登录会话 Cookie，**本机也应通过该 HTTPS 链接登录**。要恢复 localhost 登录，运行 05。

临时链接不是固定网址。电脑重启或隧道重启后链接会改变。登记了计划任务（10）时，登录后约 3 分钟新链接会自动写入 access-url.txt，也可以运行 07 查看；链接变了要重新通知用户。Cloudflare 没有为临时隧道提供持续在线保证。以后使用固定域名即可解决。

电脑保持开机、不睡眠，Docker 和网络正常，外部才能访问。公司网络如果限制 Cloudflare 隧道、Docker 下载或出站网络，需向网络管理员确认允许访问；不要绕过公司网络规则。

## 6. 数据、备份与同步

数据卷为 `trade-lab_lab_database` 与 `trade-lab_lab_documents`。程序停止或重新构建不会删除数据。

每日备份及恢复方法见 `docs/BACKUP-RESTORE.md`。备份默认保存在本机代码文件夹旁的 `trade-platform-backups`。如果要再自动复制一份到 NAS、共享文件夹或另一台电脑，在 `.env.lab` 中加一行：

```text
BACKUP_COPY_DIR=\\NAS名\共享名\trade-platform-backups
```

复制失败时，`backup.log` 会记录 `FAILED`，计划任务也会显示失败。建议定期运行 07 看一眼备份结果。

修改 .env.lab 的 ADMIN_PASSWORD 不会自动修改已有数据库账号密码；不要把它当作修改登录密码的方式。

## 7. 排查问题

- 找不到 Docker / 无法连接引擎：启动 Docker Desktop，确认使用 Linux containers。
- 8088 端口冲突：在 .env.lab 将 WEB_PORT 改为 8089，重新运行 03，用新端口访问。
- 构建出现下载或 403 错误：保留窗口错误信息，检查公司网络和 Docker 镜像仓库访问。
- 首次页面暂时打不开：Java 后端可能还在启动，运行 07，在 Docker Desktop 查看 backend 日志。
- 搬迁提示数据库非空：脚本已主动停止；不要删除数据，先确认是否选错电脑或已运行过 03。
- 外部模式 localhost 登录失败：改用 access-url.txt 中 HTTPS 地址，或运行 05 切回本地。

2026-11-22：已在 Windows 11 + Windows PowerShell 5.1 + Docker Desktop 上用当天的正式备份完整演练搬迁（09），数据件数与备份一致，原账号可登录，各画面、CSV 输出、打印正常。
