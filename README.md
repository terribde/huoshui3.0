<div align="center">

<img src="./public/favicon.png" width="104" alt="交大活水标志" />

# 交大活水 · Huoshui

**面向西南交通大学学生的教师评价、个性化选课与校园 AI 助手**

[![React](https://img.shields.io/badge/React-19-087EA4?logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-34742C?logo=nodedotjs&logoColor=white)](server/package.json)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-167858?logo=supabase&logoColor=white)](supabase/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)](docs/redis-cache-api-guide.md)

[访问网站](https://huoshui3.top/) · [项目架构](#项目架构) · [本地开发](#本地开发) · [开发文档](#开发与部署文档) · [反馈问题](https://github.com/terribde/huoshui3.0/issues)

</div>

## 项目简介

同一门课，有人更看重老师能否讲透原理，有人希望课后作业量适中。一个综合分很难同时回答这两个问题。

交大活水将学生评价与本学期排课关联起来。学生可以在符合时间、校区等条件的课程中，按个人偏好比较授课教师，也可以通过 AI 助手查询站内已有的评价。项目提供桌面端和移动端界面。

<!-- 在此放置已脱敏的真实截图，建议并排展示教师详情与智能选课。 -->

## 核心功能

| 模块 | 功能 | 代码入口 |
| --- | --- | --- |
| 教师库 | 按姓名、课程或标签检索，查看六维评分、文字评价和本学期排课 | [数据服务](src/services/supabaseService.ts) |
| 智能选课 | 按课程、学院、校区、星期和优选班筛选，调整偏好权重后重新排序 | [推荐组件](src/components/CourseRecommend.tsx) |
| AI 助手 | 通过只读工具搜索教师、汇总评分、查询已审核评价 | [AI 服务](server/ai/) |
| 评价与积分 | 提交评价、审核发奖、每日签到、查看积分流水 | [账户与审核流程](docs/user-backend-flow.md) |
| 教务助手 | 积分解锁后，通过独立的教务登录访问课表、成绩和选课页面 | [教务网关](docs/jw-assistant-deployment.md) |
| 教务通知 | 按分类、发布单位和标题检索，跳转学校或学院官网查看原文 | [通知入口](src/components/ExperienceGuideModal.tsx) |

## 技术亮点

### 可解释的选课推荐

选课推荐由[评分函数](src/lib/ratings.ts)和[前端排序逻辑](src/components/CourseRecommend.tsx)完成，无需调用大模型。

- **筛选候选课程**。根据当前学期课表匹配开课教师，保留对应的教学班、上课地点和时间。
- **计算匹配度**。按考勤宽松度、给分宽松度、努力回报、作业轻松度、师生亲和力、教学质量六项偏好，对有效评分加权计算。
- **排序**。指定课程时优先展示匹配度高的教师，未指定课程时按综合评分排序。同分时优先展示评价数量较多的教师。

匹配度反映个人偏好与已有评价的契合程度。选课资格、名额和最终结果以学校教务系统为准。

### 评价审核与数据更新

新评价先进入待审核状态。审核通过后，数据库更新教师评分统计，并为符合条件的评价发放首次奖励。Supabase 保存业务数据，Redis 缓存公开的教师、评价和课表数据。

### AI 查询与积分结算

独立的 Node.js 服务负责验证登录状态、调用模型和结算积分。模型通过限定的只读工具查询站内数据。Redis 临时保存对话上下文，服务对失败或取消的请求提供积分退回机制。

## 项目架构

前端使用 React、TypeScript、Vite 和 Tailwind CSS，分别提供桌面端与移动端界面。下图展示启用缓存 API 时的主要数据流。

```mermaid
flowchart TD
    Web["交大活水 Web"] -->|"登录、评价、积分"| DB["Supabase Auth / PostgreSQL"]
    Web -->|"教师搜索、排课查询"| API["Node.js / Express API"]
    Web -->|"对话"| AI["AI 服务"]
    AI -->|"只读查询教师与评价"| API
    AI -->|"登录校验与积分结算"| DB
    API -->|"读取公开数据缓存"| Cache["Redis"]
    API -->|"回源查询"| DB
    AI -->|"临时对话上下文"| Cache
```

### 目录导航

| 目录 | 职责 |
| --- | --- |
| [src/](src/) | React 前端、桌面端与移动端组件、评分算法与数据访问 |
| [server/](server/) | Express API、Redis 缓存、课表查询与教务网关 |
| [server/ai/](server/ai/) | 独立的 AI 服务、站内查询工具和对话管理 |
| [supabase/](supabase/) | 数据库结构与迁移脚本 |
| [tests/](tests/) | 根项目自动化测试 |
| [docs/](docs/) | 数据字典、接口说明、部署和运维手册 |

## 本地开发

使用 Node.js 22 或更高版本和 npm。在终端中运行以下命令。

```bash
git clone https://github.com/terribde/huoshui3.0.git
cd huoshui3.0
npm ci
```

> [!IMPORTANT]
> 前端缺少配置时可能回退到已有的 Supabase 项目。启动前请在根目录创建 `.env.local`，填写**测试项目**的连接信息。请勿将数据库密码或服务端密钥写入 `VITE_*` 变量，也不要提交本地配置。

```dotenv
VITE_SUPABASE_URL=https://your-test-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-test-project-public-key
VITE_CACHE_API_ENABLED=false
```

新建测试项目时，先按[空库初始化指南](docs/database-bootstrap.md)建立表结构。初始化不会导入真实课表。随后在根目录运行 `npm run dev`，打开 [localhost:3000](http://localhost:3000)。

以上步骤仅启动前端。缓存 API、AI 服务和教务助手需要分别配置，详见下方文档。

| 命令 | 用途 |
| --- | --- |
| `npm run lint` | 运行 TypeScript 类型检查 |
| `npm test` | 运行根目录测试 |
| `npm run build:cache` | 生成使用同源 `/api` 的静态前端，产物位于 `dist/` |

在 `server/` 和 `server/ai/` 目录中分别执行 `npm ci`、`npm test`，可运行对应服务的测试。

## 开发与部署文档

| 主题 | 入口 |
| --- | --- |
| 推荐逻辑 | [评分与匹配算法](src/lib/ratings.ts) · [课程筛选与排序](src/components/CourseRecommend.tsx) |
| 教师与课表 | [缓存与 API](docs/redis-cache-api-guide.md) · [服务端配置示例](server/.env.example) |
| 账号与评价 | [注册、审核和积分流程](docs/user-backend-flow.md) · [前端数据服务](src/services/supabaseService.ts) |
| 数据库 | [数据字典](docs/database-dictionary.md) · [初始化指南](docs/database-bootstrap.md) · [迁移脚本](supabase/migrations/) |
| AI 与教务 | [AI 服务](server/ai/README.md) · [教务助手配置](docs/jw-assistant-deployment.md) · [部署与回滚](docs/jw-assistant-server-handoff.md) |
| 独立问卷 | [问卷部署说明](docs/survey.md) |

根目录 Docker 和 Nginx 配置只提供静态前端。部署完整站点时，还需配置后端服务、API 反向代理和 Supabase Auth 的注册与密码重置回跳地址。

## 反馈与贡献

遇到问题或有功能建议，欢迎提交 [Issue](https://github.com/terribde/huoshui3.0/issues)。报告故障时请附上设备、浏览器、复现步骤和预期结果。公开截图请遮盖学号、姓名、成绩、账号凭据及其他个人信息。

欢迎通过 Pull Request 改进项目。请简述改动目的和验证方式，涉及界面时可附上脱敏后的桌面端或移动端截图。

感谢每一位分享上课体验的同学。写评价时，尽量说清楚课堂怎么讲、作业怎么布置、考核怎么安排，让下一位选课的同学有据可依。
