# 教务助手生产部署手册

活水首页「教务助手」进入教务主页，智能选课的「去教务选课」进入选课页。本文用于部署与回滚；[简版配置索引](./jw-assistant-deployment.md)列出所需文件和参数。

## 部署前准备

- 确认活水与 JTjwwork 两个项目的源码或对应发布包及版本。活水是 Vite 前端与 Express API；JTjwwork 是独立的 Next.js 应用，用自己的学校教务登录。
- 活水网关见 [server/jw-access.mjs](../server/jw-access.mjs)，前端入口见 [src/lib/jwAssistant.ts](../src/lib/jwAssistant.ts)，代理见 [Nginx 模板](../server/deploy/nginx-jw.conf)。
- 使用当前运维环境的 SSH 主机别名与凭据；不要把机器路径、账号配置或密钥写入仓库。确认主站和教务子域名的 DNS、HTTPS 与实际发布位置。
- 先确认目标 Supabase 项目已有 [教务助手解锁迁移](../supabase/migrations/20261207051735_add_jw_assistant_points_unlock.sql)。该迁移提供原子扣分、流水和解锁状态，不以页面可显示作为迁移成功的依据。

## 预期路由

| 流量 | 目标 |
|---|---|
| 活水主站 `/api/jw/entry`、`/api/jw/logout` 及现有教师、评价、推荐 API | 现有 Express 服务 `127.0.0.1:3001` |
| 活水主站 `/api/ai/*` | 现有 AI 服务 `127.0.0.1:3002` |
| 教务子域名 `/_huoshui/entry`、`/_huoshui/ready` 及 Nginx 内部鉴权请求 | `127.0.0.1:3001` |
| 教务子域名页面和业务 `/api/*` | Nginx 鉴权通过后转到 JTjwwork `127.0.0.1:3003` |

现有 Redis 给活水 API 提供缓存，历史配置在回环端口 `6379`。教务助手的短时票据和访问会话由单个 `3001` 进程保存，永久解锁存在 Supabase。重启后，已解锁用户从活水重新进入即可。历史部署脚本 `server/deploy/provision.py` 会重写 API 环境文件和 Redis ACL。不要把它当成增量发布脚本：它会覆盖未列入脚本的环境变量，包括 `JW_*`。沿用现有缓存服务和账号，按下面的增量步骤发布。

## 部署顺序

1. **先核对远端。** 确认 Linux 架构、Node 版本、可用内存、监听端口、Nginx 生效的站点配置，以及活水前端真实发布目录。历史 API 服务名是 `swjtu-cache-api.service`，发布链接是 `/opt/swjtu-cache/current`，环境文件是 `/etc/swjtu-cache-api.env`。以远端实况为准。保存将要改动的站点配置、环境文件和当前发布目标，备份环境文件时保留其受限权限。确认 `nginx -V` 支持 `http_auth_request_module`，并核对现有 `/api/` 和 `/api/ai/` 分流。
2. **准备 Linux 生产包。** 本地构建，线上机器只运行构建产物。使用 JTjwwork 当前锁定的 Next.js 版本，并在发布前对照 [Next.js 安全公告](https://github.com/vercel/next.js/security/advisories) 核对已修复版本；需要更新时一并提交锁文件并重新构建。使用干净的构建目录，正式包只包含运行所需文件，生产密钥从服务器环境读取。

   在锁文件已就绪的 JTjwwork 构建目录执行以下命令。

   ```bash
   npm ci --include=dev
   NEXT_OUTPUT=standalone NEXT_DIST_DIR=.next npm run build
   mkdir -p .next/standalone/.next
   cp -R .next/static .next/standalone/.next/
   cp -R public .next/standalone/
   tar -C .next/standalone -czf swjtu-jw-standalone.tar.gz .
   ```

   发布前检查压缩包里有 `server.js`、`public/`、`.next/static/` 和运行依赖，排除 `.env*`、本机 `.next` 缓存、学号账号和调试产物。[Next.js standalone 文档](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/output#automatically-copying-traced-files)
3. **先启动回环服务。** 建议放到 `/opt/swjtu-jw/releases/<版本>`，通过 `/opt/swjtu-jw/current` 指向当前版本。用独立的非 root systemd 服务启动 `node /opt/swjtu-jw/current/server.js`，环境文件建议放在 `/etc/swjtu-jw.env`，权限 `0600`。在服务器上生成随机 `SESSION_SECRET` 并直接写入环境文件。保留密钥供后续版本复用。

   ```dotenv
   NODE_ENV=production
   HOSTNAME=127.0.0.1
   PORT=3003
   YHXT_MODE=real
   YHXT_DEBUG_ENABLED=0
   SESSION_SECRET=<在服务器生成，填入随机值>
   ```

   确认 `3003` 仅在回环监听，`http://127.0.0.1:3003/login` 可访问。另从生产机确认能解析并通过 HTTPS 连到 `yhxt.swjtu.edu.cn`、`cas.swjtu.edu.cn`。本地登录页可打开，只能证明 JTjwwork 已启动。学校上游连通性要单独核对，满足后再开放扣分入口。
4. **配置独立 HTTPS 站点。** 确认子域名 DNS 和证书，将 `nginx-jw.conf` include 到该子域名的 HTTPS `server` 块。保留回环限制和 `auth_request`。域名或端口若调整，同步核对模板中的 `proxy_pass`、`proxy_redirect`、回活水地址及以下变量。先 `nginx -t`，通过后按远端现有方式重载。[Nginx 鉴权模块](https://nginx.org/en/docs/http/ngx_http_auth_request_module.html)
5. **发布活水网关，再发布卡片。** 把包含教务网关的新 Express 版本发布到现有 `3001`，增量加入以下环境变量并重启该服务。两个 HTTPS 来源按下面的格式填写，末尾无斜杠。当前实现会在启动时解析这三个变量，格式错误可能使整个 `3001` 无法启动。先验收原有 API，再用活水现行构建方式发布前端。历史缓存版构建命令是 `npm run build:cache`，前端只发布到已核对的正式站点目录。

   ```dotenv
   JW_HUOSHUI_ORIGIN=https://huoshui3.top
   JW_GATEWAY_ORIGIN=https://jw.huoshui3.top
   JW_UPSTREAM_URL=http://127.0.0.1:3003
   ```

   活水的教务入口使用正式 HTTPS 域名。仍在使用 HTTP 或 IP 入口的用户应先进入正式域名，来源校验保持开启。

## 验收与回滚

- **服务和路由**。确认 JTjwwork 与活水 API 都在运行。教务子域名 `GET /_huoshui/ready` 返回 204。无教务访问会话直访 `/selection` 回到活水 `/?jw=selection`，直访 `/api/schedule` 返回 401。确认活水原有教师、推荐和 AI 入口仍走各自的后端，记录服务状态及实测内存。
- **用户流程**。用未登录窗口进入正式活水域名，确认两个按钮均提示登录。用已解锁的活水账号观察跳转，首页到 `/dashboard`，推荐入口到 `/selection`，随后仍需学校教务登录。学校凭据由用户在浏览器自行输入。部署验收使用只读操作和已有解锁账号，首次 200 积分扣费实测由用户另行决定。
- **遇到阻塞**。端口、DNS、证书或学校上游有问题时，可先完成回环部署和本地验收，保持付费入口关闭，并报告具体阻塞及已完成的步骤。对远端尚未核实的配置按未知记录。
- **回滚**。如果新版本影响原有接口或教务访问校验，恢复本次改动的 Nginx 站点文件及活水前后端发布目标，恢复 API 环境文件，验证配置后重载 Nginx 并重启受影响服务。需要停用教务时，停用新子域名配置和 JTjwwork 服务。保留 Supabase 的解锁状态和历史积分流水。

发布记录应包含正式入口、实际端口、部署版本和位置，以及逐项验收结果。
