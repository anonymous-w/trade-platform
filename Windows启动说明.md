# 在实验室 Windows 电脑运行

本包包含当前完整业务代码、数据库迁移、通知中心、期限管理表导入，以及 Windows PowerShell 启动/迁移脚本。无需在 Windows 另外安装 Java、Maven、Node.js、PostgreSQL 或 Python；首次构建需要联网下载 Docker 镜像和依赖。

## 1. 准备电脑

- 安装 Docker Desktop for Windows，按安装向导启用 WSL 2 和虚拟化，必要时重启。
- 官方安装说明：https://docs.docker.com/desktop/setup/install/windows-install/
- 使用 Linux containers 模式，打开 Docker Desktop，等待引擎正常运行。
- 建议电脑至少 8 GB 内存，并有约 15 GB 以上空闲空间供镜像和构建缓存使用。
- 为长期演示连接电源，设置通电时不睡眠。锁屏可以，睡眠/断网/退出 Docker 会中断访问。
- 如果需要重启电脑后自动恢复，启用 Docker Desktop 登录时启动。Windows 尚未登录或 Docker 尚未启动时，网站不会自动可用。

## 2. 解压代码与业务数据

建议把代码包解压到 `C:\trade-platform-windows`。打开后应直接看到 `01-initialize.cmd`、`backend`、`frontend` 等文件，而不是再套一层同名文件夹。

将业务数据压缩包解压，把其中整个 `business-data` 文件夹放到上述代码根目录。结构应为：

```text
C:\trade-platform-windows\
  01-initialize.cmd
  02-restore-business-data.cmd
  03-start.cmd
  ...
  backend\
  frontend\
  deploy\compose.lab.yml
  scripts\lab.ps1
  business-data\
    database.dump
    manifest.json
    documents\
```

代码包不含现有密码、真实 Excel 或数据库备份；业务数据包包含私有业务数据和原始附件，不能上传 GitHub 或公开共享。请使用可信方式转移两个包。

## 3. 第一次启动（保留当前业务数据）

1. 双击 `01-initialize.cmd`。它会生成 `.env.lab` 和 `lab-login.txt`，为实验室环境生成全新的随机密码，不会使用旧电脑的密码。
2. 双击 `02-restore-business-data.cmd`。脚本检查备份校验值，构建应用、恢复数据库、复制附件并启动。首次下载和构建可能花费较长时间，等待窗口显示恢复数量。任何 ERROR 都需要处理，不要连续乱点其他启动脚本。
3. 浏览器打开 **http://localhost:8088**。
4. 用户名为 **lab_admin**，密码见代码根目录 **lab-login.txt**。

注意：一定要先恢复再启动。如果先运行 `03-start.cmd`，数据库会被初始化成空系统，此后恢复脚本会拒绝覆盖，以保护已有数据。这种情况先联系协助处理，不要自行删除数据卷。

恢复的实验室副本会禁用原数据库内的旧用户，仅启用新的 lab_admin；原电脑不受影响。恢复只执行一次，后续不要重复运行。

如果完全不需要现有数据，执行 01 后直接执行 03 即可得到空系统。

## 4. 每次启动、关闭和检查

| 文件 | 作用 |
|---|---|
| `03-start.cmd` | 构建或更新本机镜像并启动，保留现有数据库。未改代码时会复用缓存 |
| `04-enable-public-link.cmd` | 开启 Cloudflare 免费临时 HTTPS 外部链接；首次运行需要下载官方隧道镜像 |
| `05-local-only.cmd` | 关闭外部访问，并恢复本机 HTTP 登录 |
| `06-stop.cmd` | 关闭演示容器，保留数据库和附件 |
| `07-status.cmd` | 查看容器状态 |

所有脚本只管理 `trade-lab` 项目，不使用旧电脑的项目名或数据卷。不要执行 `down -v` 或在 Docker Desktop 删除数据卷。

## 5. 给别人远程验收

确认本机运行正常后，双击 **04-enable-public-link.cmd**。等待显示 `https://……trycloudflare.com`，最新地址也保存在 **access-url.txt**。

把链接、用户名和 lab-login.txt 中的密码交给获准验收的人。该账号是应用管理员，可以查看真实业务数据、下载原始文件及测试导入；不要分享整个 .env.lab 或备份文件。

开启外部模式后，会启用 Secure 登录会话 Cookie，**本机也应通过该 HTTPS 链接登录**。要恢复 localhost 登录，运行 05。

临时链接不是固定网址。电脑重启或隧道重启后链接可能改变，重新运行 04 获取当前地址。即使 Docker 自动恢复，也要重新确认链接。Cloudflare 没有为临时隧道提供持续在线保证。

电脑保持开机、不睡眠，Docker 和网络正常，外部才能访问。实验室网络如果限制 Cloudflare 隧道、Docker 下载或出站网络，需向实验室网络管理员确认允许访问；不要绕过单位网络规则。

## 6. 数据、备份与同步

数据卷为 `trade-lab_lab_database` 与 `trade-lab_lab_documents`。程序停止或重新构建不会删除数据。

实验室电脑与原电脑是独立副本，修改不会自动互相同步。首次迁移包不是今后的自动备份；正式使用前应安排定期数据库及附件备份。

修改 .env.lab 的 ADMIN_PASSWORD 不会自动修改已有数据库账号密码；不要把它当作修改登录密码的方式。

## 7. 排查问题

- 找不到 Docker / 无法连接引擎：启动 Docker Desktop，确认使用 Linux containers。
- 8088 端口冲突：在 .env.lab 将 WEB_PORT 改为 8089，重新运行 03，用新端口访问。
- 构建出现下载或 403 错误：保留窗口错误信息，检查实验室网络和 Docker 镜像仓库访问。
- 首次页面暂时打不开：Java 后端可能还在启动，运行 07，在 Docker Desktop 查看 backend 日志。
- 恢复提示数据库非空：脚本已主动停止；不要删除数据，先确认是否选错目录或提前启动。
- 外部模式 localhost 登录失败：改用 access-url.txt 中 HTTPS 地址，或运行 05 切回本地。

迁移脚本已在 PowerShell 7 和独立 Docker 数据库验证恢复流程；当前助手环境不是 Windows，Windows PowerShell 5.1 / Docker Desktop / WSL2 的实际组合需在目标电脑首次启动时最终确认。
