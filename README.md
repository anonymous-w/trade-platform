# 輸出管理システム

**v1.0（2026-11-22，首个正式版本）**

管理インボイス集計・パッキングリスト集計・5年間監視（期限管理表）的 Web 系统。界面为日文。

## 1. 功能

| 模块 | 内容 |
|---|---|
| 輸出管理一覧 | インボイス／パッキングリスト的检索、分页、列排序、CSV 输出与印刷；检索条件・页码・排序保存在网址中；インボイス检索结果显示按契约的金额合计 |
| データ取込み | 三种 Excel（インボイス集計・パッキングリスト集計・期限管理表）：预览 → 确认 → 保存；保存原文件与行级记录，可下载原文件 |
| データ登録 | インボイス・パッキングリスト・5年間監視的手工登记 |
| 5年間監視記載 | 按记录上的期限显示状态（期限超過／30日以内／予定あり／完了）；首页「近日期限」；期限前 30 天・7 天及超期时发站内通知。**不判定法律上的监视义务** |
| 详情画面 | 全字段、编辑・删除・复原、同じ契約番号の資料（契约号完全一致的资料作为参考列出） |
| システム管理 | 用户管理（角色・登録／取込み权限・密码再设定）、削除済みデータ（复原・完全删除） |
| 通知中心 | 个人操作通知与期限通知，见 [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md) |
| 窄屏 | 响应式；手机上一览默认以卡片显示 |

## 2. 运行

正式运行环境是一台 Windows 电脑上的 Docker Desktop，用代码根目录的 `01`〜`10` 脚本操作。安装、启动、外部链接、备份和搬迁步骤见 **[Windows启动说明.md](Windows启动说明.md)**；备份与恢复见 [docs/BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md)。

以后使用固定域名部署到云服务器的配置在 `deploy/compose.cloud.yml`，说明见 [docs/CLOUD-DEPLOYMENT.md](docs/CLOUD-DEPLOYMENT.md)（尚未启用）。

## 3. 开发

技术栈：后端 Spring Boot 3（Java 21、JDBC、Spring Security、Flyway、Apache POI），前端 Vue 3 + TypeScript + Element Plus，数据库 PostgreSQL 17，前端由 nginx 提供并反向代理 `/api`。

本地开发需要 Java 21、Maven 3.9+、Node 22、PostgreSQL 17：

```bash
# 终端 A：后端（数据库连接和管理员密码通过环境变量设置，见 deploy/compose.lab.yml）
cd backend && mvn spring-boot:run
# 终端 B：前端，http://localhost:5173，/api 代理到 localhost:8080
cd frontend && npm ci && npm run dev
```

代码约定：

- 后端使用 google-java-format 格式；格式化提交已登记在 `.git-blame-ignore-revs`。
- 前端使用 Prettier（`npm run format`）。接口返回类型定义在 `frontend/src/api/types.ts`，不使用 `any`。
- 数据库结构只通过 `backend/src/main/resources/db/migration` 的 Flyway 迁移变更，已执行的迁移文件不要修改。

## 4. 测试

上线前一次运行全部检查（前端格式・类型・画面测试，后端单元・接口测试）：`powershell -ExecutionPolicy Bypass -File scripts\check-all.ps1`。单独运行：

```bash
cd backend && mvn test                         # 后端单元测试（Excel 解析、输入校验等）
cd frontend && npx vue-tsc --noEmit            # 类型检查（strict）
cd frontend && npx playwright test             # 前端画面测试（接口为模拟数据）

# 后端接口测试（backend/src/test/java/**/*IT.java）：登录・CSRF・权限、检索、手工登记、
# 编辑的版本检查、删除・复原・完全删除、5年監視提醒、通知，以及三种 Excel 导入（用合成工作簿：
# 预览→确认→保存、重复文件、错误行、原文件保存）。使用内存中的临时 PostgreSQL，不碰正式数据。
docker compose -f tests/integration/compose.backend-it.yml run --rm it
docker compose -f tests/integration/compose.backend-it.yml down
```

`tests/integration/compose.workbooks.yml` 是隔离的 QA 环境（端口 8188，数据库在内存中，停止即清空），用于上线前在浏览器中确认。

## 5. 目录

```text
├── 01〜10-*.cmd        Windows 运行脚本（调用 scripts/lab.ps1）
├── backend/            Spring Boot；db/migration 为数据库迁移
├── frontend/           Vue 3；nginx.conf 为站点与安全头配置
├── deploy/             compose.lab.yml（正式运行）、compose.cloud.yml + Caddyfile（云端，未启用）
├── docs/               备份恢复、数据库表、通知、期限管理表导入等说明
├── scripts/            lab.ps1（运行脚本本体）、init-cloud-env.py
└── tests/integration/  QA 环境（compose.workbooks.yml）与后端接口测试环境（compose.backend-it.yml）
```

## 6. 接口概览

| 接口 | 方法 | 功能 |
|---|---|---|
| `/api/auth/csrf`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` | GET/POST | 认证 |
| `/api/business-exports` | GET | 输出管理一览（`type`、条件、`page`、`sort`、`order`） |
| `/api/business-exports/details/{kind}/{id}` | GET | 记录详情 |
| `/api/business-records/...` | GET/PUT/DELETE/POST | 编辑、删除、复原、完全删除、履历 |
| `/api/related-records?contract=&kind=&id=` | GET | 契约号完全一致的资料（参考） |
| `/api/imports/{invoices,packing,deadlines}/...` | GET/POST | Excel 预览・保存・履历・原文件 |
| `/api/manual-registrations`, `/api/export-registrations` | POST/GET/PUT | 手工登记 |
| `/api/deadlines`, `/api/deadlines/{id}`, `/api/deadlines/upcoming` | GET | 5年間監視一览・详情・首页近日期限 |
| `/api/notifications/...` | GET/POST/DELETE | 站内通知 |
| `/api/admin/users/...` | GET/POST/PUT | 用户管理（管理员） |

## 7. 数据与安全

- 真实 Excel、数据库备份、`.env.lab`、`lab-login.txt` 不得提交 Git 或上传到公开位置（已在 `.gitignore` 中排除）。
- 登录：连续输错 3 次锁定 3 分钟；nginx 按客户端限制登录请求频率。外部访问时会话 Cookie 为 Secure。
- nginx 设置 CSP 等安全头；带哈希的静态文件长期缓存，index.html 每次确认。
- 数据库表清单见 [docs/DATABASE-TABLES.md](docs/DATABASE-TABLES.md)。
