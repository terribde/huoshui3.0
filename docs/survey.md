# 独立问卷 /survey

页面：src/survey/Survey.tsx。前后端共用题目：server/survey/schema.json。
问卷 27 题、6 部分；27 选答，20 仅 19=C 时必答，其余必答。
“其他”最多 500 字，开放题最多 2000 字。答案只保留在当前页面内存，刷新会清空。
问卷不启动主站访问统计、不关联账号、不在答卷库保存 IP。Nginx 原有访问日志独立于答卷库。

## 开发和验证

Node 需支持 node:sqlite（建议 Node 22.13+ 或 24）。
使用现有服务环境运行 server/index.mjs；Windows 本地将 SURVEY_DB_PATH 设为本地可写路径。
前端 npm run dev 的 /api/survey 代理到 127.0.0.1:3001。
验证：npx tsc --noEmit；npm run build；node --test server/test/survey.test.mjs。

## 部署

1. 将 server/app.mjs、server/index.mjs 和完整 server/survey 目录同步到现有 API 发布目录。
2. 数据库默认 /var/lib/swjtu-cache/survey.sqlite，可通过 SURVEY_DB_PATH 覆盖。现有 systemd StateDirectory 已提供此目录。不可放在发布目录或网站静态目录。
3. 重启 swjtu-cache-api.service；确认 /health 正常。
4. 用现有正式构建命令 npm run build:cache 构建，并按原发布流程上传 dist。
5. 现有 server/deploy/nginx-cache.conf 已将 /api/ 转发到 3001；现有 SPA fallback 支持 /survey 刷新。若实际站点未启用这两项，需先补齐。根目录 Docker Compose 仅静态托管，单独使用它不提供问卷后端。
6. 验证 /survey、/survey/ 与提交成功页，并检查数据库产生记录。线上验证答卷应明确标记为测试，分析时排除。

当前修改未执行线上部署。前端原有其他未提交修改未回滚；部署整站前应同时核对它们。
答卷库通过 SQLite 在线备份功能备份；运行时不要仅复制主文件而忽略 WAL。
目前提供提交幂等（同一页面重试仅一份），不保证每个自然人仅提交一次。

## 导出（网页完成后补充）

在服务器私有目录执行，输出不要放在公开网站目录：

```sh
node /opt/swjtu-cache/current/survey/export.mjs /var/lib/swjtu-cache/survey.sqlite /私有目录/survey-results.csv
```

输出文件须不存在，避免覆盖。CSV 包含 UTF-8 BOM，Excel 可直接打开；多选按选项输出 1/0，跳过的条件题为空；单选保存选项字母；其他与开放题保留文本。文本做 CSV 转义和公式注入防护。提交时间为 UTC。导出只读数据库。

## 2026-11-06 实际上线

已部署 https://huoshui3.top/survey/；/survey 自动跳转并返回 200。
为避免发布主站其他未完成改动，本次使用独立 React 入口：survey/index.html、src/survey/main.tsx。
构建命令：node scripts/build-survey.mjs。只发布 release/survey/index.html 和 assets/ 至 /www/wwwroot/huoshui3.top/survey/。
未覆盖主站首页，未修改 Nginx 或 temp.com 站点。
后端基于线上 app.mjs/index.mjs 增量修改，保留线上 analytics 的 authClient 参数。
修复启动等待全量缓存同步的问题：先监听接口，再后台 cache.synchronize，原请求缓存回源行为保留。
SQLite：/var/lib/swjtu-cache/survey.sqlite，属主 swjtu-cache，权限 0600。
验证：主页、问卷及所有引用资源 200；提交 201；同编号重试仅落库一条；非法提交 400。
测试答卷已按唯一编号清理。按用户要求，未进行浏览器视觉审查。
上文“尚未部署”是初始开发阶段记录，以本节为准。后续单独更新问卷优先使用本节独立构建流程。
