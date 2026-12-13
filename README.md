# 交大活水

教师评价、教务通知和智能选课站点。主应用使用 React + Vite；数据和登录由 Supabase 提供，Express 提供缓存 API 与教务网关，AI 是单独的 Node 服务。

## 本地开发

使用 Node.js 22 或以上版本。在仓库根目录运行：

```sh
npm ci
npm run dev
npm run lint
npm test
npm run build:cache
```

`npm run lint` 目前执行 TypeScript 类型检查。根目录测试在本地运行，课表编码测试使用程序生成的样本，不需要真实课表 CSV。`npm run build:cache` 生成使用同源 `/api` 的静态前端，产物在 `dist/`；它不会启动后端，也不会把文件发布到线上。

本地联调请配置测试 Supabase 项目的 URL 和可公开的前端 key。当前前端未配置时仍会回退到现有项目；不要用缺少环境变量的构建做评价、积分或账号写入测试。后端环境示例见 [server/.env.example](server/.env.example)，后端和 AI 的回归测试分别从 `server/` 和 `server/ai/` 运行 `npm ci && npm test`。

## 当前接口与部署索引

| 功能 | 当前入口 |
| --- | --- |
| 教师、课表推荐、缓存 | [Node API 说明](docs/redis-cache-api-guide.md#4-node-api-调用) · [服务端路由](server/app.mjs)。教师列表使用 `query`、`collegeId`、从 0 开始的 `page`。 |
| 提交评价、登录、积分 | [前端 Supabase 调用](src/services/supabaseService.ts) · [账户与权限](docs/user-backend-flow.md)。新评价经 Supabase 提交，待审核；通过后才奖励积分。没有 `POST /api/reviews`。 |
| 教务助手 | [配置速查](docs/jw-assistant-deployment.md) · [生产部署、验收和回滚](docs/jw-assistant-server-handoff.md) |
| AI 对话 | [AI 服务接口](server/ai/README.md#网站协议) · [HTTP 路由源码](server/ai/web.mjs) |
| 独立问卷 | [问卷部署说明](docs/survey.md) |
| 数据库 | [数据字典](docs/database-dictionary.md) · [空库初始化](docs/database-bootstrap.md) · [SQL](supabase/) |

根目录 Docker/Nginx 配置提供静态前端，不是全栈部署。生产环境还需要按相应文档转发 API，并核对 Supabase Auth 的注册与密码重置回跳地址。旧 [接口设计稿](API_INTEGRATION_GUIDE.md) 仅用于历史参考。
