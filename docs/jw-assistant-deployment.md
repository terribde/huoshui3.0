# 教务助手部署

活水首页和「智能选课」使用同一个 `POST /api/jw/entry`。活水登录后，首次使用需要确认扣除 200 积分。扣分、积分流水和解锁状态由 Supabase 的 `unlock_jw_assistant()` 一次写入。JTjwwork 继续使用自己的学校教务登录。

完整的生产部署、验收和回滚见 [运维手册](./jw-assistant-server-handoff.md)。

## 配置速查

1. 确认目标 Supabase 项目已应用 [教务助手解锁迁移](../supabase/migrations/20261207051735_add_jw_assistant_points_unlock.sql)。
2. 让 JTjwwork 的生产服务只监听 `127.0.0.1:3003`。例如，在 standalone 部署目录以 `HOSTNAME=127.0.0.1 PORT=3003 node server.js` 启动，并正常配置教务服务的环境变量。
3. 为 `jw.huoshui3.top` 配置 DNS 和 HTTPS，在专用站点的 `server` 块中 include [nginx-jw.conf](../server/deploy/nginx-jw.conf)。Nginx 需要 `http_auth_request_module`。验证 `nginx -t` 后再重载。若使用其他域名或端口，同步修改 include 和下面的环境变量。教务子域名应专用于当前网关。
4. 更新活水 API 服务，在其服务端环境文件中配置以下值并重启。现有主站 `/api/` 继续代理到该服务。增量更新环境文件，不要重跑会覆盖 `JW_*` 的旧 `provision.py`。

```dotenv
JW_HUOSHUI_ORIGIN=https://huoshui3.top
JW_GATEWAY_ORIGIN=https://jw.huoshui3.top
JW_UPSTREAM_URL=http://127.0.0.1:3003
```

5. 发布活水前端。三个变量未全部设置、教务子域名未启动或回环上的教务登录页不可用时，入口不会发起扣分。部署后检查未解锁用户直访子域名业务页面会返回活水，直访 API 会收到 401。

网关在现有活水 API 进程内保存一次性入场票据和短时访问会话。服务重启后，已解锁用户可从活水重新进入，无需再次扣分。教务子域名禁用了 JTjwwork 的 Service Worker，以避免设备离线时显示先前缓存的页面。
