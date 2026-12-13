# 空 Supabase 项目初始化

只用于尚未安装活水表的 Supabase 测试或新项目，不用于现有生产数据库的升级。目标需已具备 Supabase Auth 与默认角色。这个入口不连接数据库、不导入真实课表，也不创建真实用户、爬虫账号或积分数据。

```sh
node scripts/build-db-bootstrap.mjs > /tmp/huoshui-bootstrap.sql
# 确认 SUPABASE_DB_URL 指向预期的全新项目。不要把连接串写入仓库。
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f /tmp/huoshui-bootstrap.sql
```

生成器的阶段清单是空库安装顺序。基础 schema 已包含 P1；随后安装社区 v2、课表结构和其余组件。课表结构必须早于快照 RPC。AI 积分 SQL 也在清单内。已有迁移及其内容不变。

阶段分别提交；如果有阶段失败，保留报错并在干净测试库重试，不要对已部分初始化的库盲目重新执行。后续如需真实课表，遵循 [课表导入说明](../schule2026-2027-1/导入课表说明.md)。现有数据库的变更仍按对应迁移的升级和验收文档执行；不要为对齐新库顺序而重跑历史脚本。

`node --test tests/db-bootstrap.test.mjs` 使用本地临时 PostgreSQL 环境检查安装顺序、缓存 RPC 和关键权限，不连接线上。
