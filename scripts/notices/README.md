# 教务通知

GitHub Actions 的 Sync notices 每小时同步近 7 天。主分支的同步脚本或工作流更新时自动回填近 30 天，也可以手动指定 1–365 天。保留原来的爬虫账号配置。在仓库 Actions Secrets 中添加 `DEEPSEEK_API_KEY`，无需配置到网站或 Node 服务。

归档 URL 只用于去重。采集器保存学校原文地址，先入库，再从全表读取最多 500 条待分类记录，按每批 20 条发送公开通知编号、标题、发布单位及可用的栏目名。缺少密钥时仍同步通知。分类失败时，空分类记录留到后续任务重试。标题或发布单位更新后会重新分类。其它通知是有效类别，和空分类不同。

## 线上发布顺序

1. 应用 `notice_categories_and_original_urls` 迁移。确认同步任务完成，检查历史通知的 `original_url` 和 `category` 覆盖情况。
2. 先更新现有 Node 缓存 API 的 `server/notices.mjs`，按线上流程使新模块生效。通知查询用进程内 60 秒缓存，无需清 Redis。旧前端可读新接口。
3. 请求 `/api/notices?category=考试&pageSize=5`，确认每项有 `category` 且 `url` 为学校官网原文或 null。换成「考研」检查筛选和 X-Cache，再重复请求检查缓存命中。
4. 使用 `npm run build:cache` 构建并发布静态资源。若接口仍缺少分类字段，新版前端会提示服务更新，避免误用旧归档链接。

本地测试使用 `python -B -m unittest discover -s scripts/notices/tests`、`npm --prefix server test` 和 `npm test`，无需真实模型密钥。
