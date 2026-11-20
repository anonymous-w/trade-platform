# 独立云端验收环境

状态：提供部署配置，尚未创建云资源、配置 DNS 或取得公网 HTTPS 证书。不要把本机 .env 或业务数据直接上传到 GitHub。

## 服务器与账号

建议 Ubuntu 24.04 LTS、至少 2 核 / 4 GB 内存、50 GB 磁盘，单机部署用于少量验收用户。构建时顺序构建前后端，避免内存峰值叠加。

免费云服务器候选：Oracle Cloud Always Free 的 Ampere A1（ARM64）。2026-10-19 官方文档显示免费配额为每月 1,500 OCPU 小时、9,000 GB 内存小时，等价 2 OCPU / 12 GB；以账户控制台实际免费额度为准。免费实例须在 Home Region 创建，库存不足或闲置回收会影响可用性。需要在 ARM64 服务器上重新构建镜像，不直接使用本机已有镜像。参考：https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm 。

未创建云账户或实例，不保证免费资源即时可用。不要为解决库存问题自动升级付费账户。DNS 和公网证书需在服务器可用后配置。

验收方获得应用 ADMIN 角色，可以使用现有导入等管理功能；不提供服务器 SSH、数据库密码或云账户权限。新环境默认空数据库，是否复制真实业务数据及附件需要由数据持有人决定。现有 USER 角色对共享业务数据没有按客户隔离，因此不要在同一验收库混放不允许验收方查看的资料。

准备一个自己控制的域名或子域名，将 A 记录指向服务器固定公网 IPv4。没有配置 IPv6 时不要设置 AAAA。云防火墙开放 TCP 80/443；SSH 22 仅允许自己的管理 IP。数据库、Java 后端和前端容器均不直接发布主机端口。

## 首次部署

1. 按 Docker 官方 Ubuntu 文档安装 Docker Engine 和 Compose 插件：https://docs.docker.com/engine/install/ubuntu/
2. 在服务器下载代码（私有仓库使用账户授权，不把令牌写入命令或仓库）。

```bash
git clone https://github.com/anonymous-w/trade-platform.git
cd trade-platform
python3 scripts/init-cloud-env.py review.example.com
```

把示例域名换成自己的实际域名。脚本以 600 权限生成根目录 `.env.cloud`，包含独立的随机数据库密码和验收管理员密码，已被 .gitignore 排除；重复执行不会覆盖现有配置。管理员账号默认为 review_admin。不要将整个配置文件发给验收方，只单独交付应用账号密码。

所有命令均在项目根目录执行，必须显式使用下面的独立配置，不与本地 docker-compose.override.yml 合并：

```bash
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml config --quiet
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml build backend
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml build frontend
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml up -d
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml ps
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml logs --tail=100 backend gateway
```

Caddy 根据域名申请和续期 HTTPS 证书，80/443 必须可达，DNS 必须正确。详情：https://caddyserver.com/docs/automatic-https 。首次证书申请需联网，失败时查看 gateway 日志。只通过 `https://自己的域名` 登录；会话 Cookie 已强制 Secure。不要开放 8080/8088/5432/5433 作为替代入口。

## 交付前核验

- HTTPS 证书正常，HTTP 自动跳转，未登录业务 API 返回 401。
- 管理员登录、退出、刷新和重新登录正常。
- 用获准的测试 Excel 完成预览、确认、重复跳过，再从销售与监视页面查到同一记录。
- 原始附件下载、通知、搜索和分页正常。
- 从服务器之外的网络再次访问验证；不要只在服务器本机测试。

## 停止、恢复、备份

```bash
# 关闭网站，保留数据。服务器资源仍可能继续收费。
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml stop
# 重新启动
docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml start
```

变更或更新前先备份数据库、附件数据卷及私有配置。数据库备份示例：

```bash
mkdir -p backups
chmod 700 backups
(umask 077; docker compose --env-file .env.cloud -p trade-review -f deploy/compose.cloud.yml exec -T db pg_dump -U trade_user -d trade_platform -Fc > "backups/review-$(date +%Y%m%d-%H%M%S).dump")
```

验收资料包含数据库内原始 Excel，其他附件可能位于 cloud_documents 卷；仅备份数据库不能替代附件卷备份。备份应复制到服务器之外并验证恢复。不要执行 `down -v`，这会删除业务数据卷。修改 `.env.cloud` 中 ADMIN_PASSWORD 不会改变已有用户的密码；初始化账号仅在空用户表时创建。
