# DDL Guard · 捏住那只虫子

> 一个给大学生用的「防漏」日程管家：复制一条群通知，它替你记下来；到点先用温和卡片提醒，再不动手，就让一只全屏蟑螂拦住你。

DDL Guard 解决的不是「记不住」，而是**「看到了、当时没处理、后来忘了」**。它把「消息 → 任务 → 提醒 → 动手」压缩成一次复制，并用「追杀时刻」把「该开始了」变成一次躲不掉的物理事件。

![今天](docs/screenshots/01-today.png)

## 这是什么

- **两条录入口**：复制群消息自动解析成任务；或者用一句口语（「周五下午交实验报告，提前两小时提醒我」）直接记一条。
- **分档提醒**：远期在 16:30 温和提醒；临期按「截止前 6 小时 / 3 小时 / 1 天 / 3 天」倒排；22:00–07:00 不打扰。
- **追杀时刻**：每条任务可以设「截止前 N 分钟」，到点还没完成，就弹出关不掉的全屏页，唯一出口是「现在就去做」。
- **大任务拆解**：把「一次坐不完」的事拆成 2–5 段，每段有自己的截止和提醒。
- **拉人监督**：生成一个只读链接给朋友，到点没完成会给他发邮件。
- **全部本地可控**：任务库可以只用本地 JSON，不依赖任何云服务。

| 温和提醒 / 盘点 | 追杀时刻（全屏） |
|---|---|
| ![盘点](docs/screenshots/09-digest.png) | ![追杀](docs/screenshots/10-roach.png) |

## 架构

```
面板（浏览器）             assets/app/index.html + app.js + api.js
    │  HTTP 127.0.0.1:47823
    ▼
panel.mjs                 本地 HTTP 服务：页面 + /api/*（只做转发与校验）
    │  子进程
    ▼
tasks.mjs                 任务读写、提醒计划、状态机
plan.mjs                  零 I/O 的提醒时刻纯函数（有测试）
    │
    ▼
Supabase（可选） 或  ddl-guard/data/tasks.jsonl（本地模式）

alarm.mjs  ── 每 60 秒 ──▶ tasks.mjs due ──▶ remind.mjs（温和卡片 / 追杀全屏）
```

- 规则不写在代码里：抽取、拆解、提醒策略都在 `.opencode/skills/ddl-guard/references/*.md`。
- 模型调用只有一个出口：`scripts/llm.mjs`（默认走 DeepWorks 网关，也可用环境变量换成任意兼容网关）。
- 提醒时刻计算是纯函数：`scripts/plan.mjs` + `scripts/tests/`，可以离线验证。

## 快速开始

**要求**：Windows 10/11（弹窗部分依赖 Edge；命令行与页面本身是跨平台的）、Node.js ≥ 20.6。项目**没有 npm 依赖**，不需要 `npm install`。

### 1. 零配置看数据（本地模式）

不创建 `.env` 时，任务会写到 `ddl-guard/data/tasks.jsonl`：

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs list
```

新建一条（先写一个 UTF-8 的 `batch.json`）：

```json
{"tasks":[{"title":"提交实验报告","due_text":"明天下午5点","due_at":"2026-12-03T17:00:00+08:00","confidence":0.9}]}
```

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs save --file batch.json
```

### 2. 打开面板

```powershell
node .opencode/skills/ddl-guard/scripts/panel.mjs
```

浏览器打开 `http://127.0.0.1:47823`。面板启动时会自动把提醒守护进程 `alarm.mjs` 拉起来。

### 3. 提醒与追杀

```powershell
node .opencode/skills/ddl-guard/scripts/alarm.mjs --detach   # 后台常驻，每 60 秒检查一次
node .opencode/skills/ddl-guard/scripts/alarm.mjs status
node .opencode/skills/ddl-guard/scripts/tasks.mjs due --dry  # 只看这一轮该提醒谁，不弹窗
```

到点的温和提醒会开一个右下角小窗；到「追杀时刻」会开全屏页，必须点「现在就去做」并算对一道三位数才会关闭。**完成只能在面板勾选**，弹窗不代表完成。

### 4. AI 解析（可选）

复制群消息自动解析需要模型凭证。三种方式任选其一：

```powershell
$env:DDLG_LLM_KEY="你的 key"
$env:DDLG_LLM_BASE="https://your-gateway/v1"   # 兼容 OpenAI Chat Completions 的网关
$env:DDLG_LLM_MODEL="your-model"
```

没有凭证时，面板「记一条」会退回本地规则解析（标题、时间仍可用），不会报错中断。

### 5. 云端模式（可选）

1. Supabase SQL Editor 执行 `ddl-guard/supabase/schema.sql`；
2. 复制 `ddl-guard/.env.example` 为 `ddl-guard/.env`，填 `SUPABASE_URL` 与 `SUPABASE_SERVICE_ROLE_KEY`；
3. `node .opencode/skills/ddl-guard/scripts/tasks.mjs list` 能列出任务即成功。

> `service_role` key 只在本机脚本里用，绝不要放进任何前端页面。监督页是另一套：`ddl-guard-supervise/` 用 publishable key + 数据库函数 `supervise_view`。先生成前端配置，再按该目录的 `sql/supervise_view.sql` 建函数：
>
> ```powershell
> cd ddl-guard-supervise
> node build.mjs     # 读取 ../ddl-guard/.env，生成 public/config.js
> ```

## 目录

```
.opencode/skills/ddl-guard/     本体：规则、脚本、界面、知识库
  SKILL.md                      给 Agent 的完整操作手册（也解释了设计取舍）
  references/                   抽取 / 拆解 / 提醒 / 体量 / 起步步骤规则
  knowledge/                    校历、提交渠道（本校事实）
  scripts/                      tasks / plan / panel / alarm / remind / llm ...
  assets/app/                   面板与三种窗口
ddl-guard/                      运行数据（不提交）、建表 SQL、.env.example
ddl-guard-supervise/            监督人只读页（Cloudflare Pages + Supabase RPC，可选）
docs/screenshots/               界面截图
```

## 测试

```powershell
node .opencode/skills/ddl-guard/scripts/plan.test.mjs
node .opencode/skills/ddl-guard/scripts/tests/plan.v2.test.mjs
node .opencode/skills/ddl-guard/scripts/tests/when.test.mjs
```

`plan.mjs` 是零 I/O 的纯函数，测试不需要数据库、不需要网络。

## 已知限制

1. **弹窗是 Windows 专属**：全屏追杀用 Edge kiosk，窗口定位用 PowerShell。命令行与网页本身跨平台。
2. **AI 解析依赖模型凭证**；没有凭证时只走规则兜底。
3. **前端是「v4 原型 + 适配层」**：`app.js` 保留原型结构，`api.js` 负责接后端。备忘、待确认状态、自动提醒四档等少数入口仍是前端本地状态，刷新会回退。这是下一轮重构的重点。
4. **可选服务**：Supabase、Cloudflare Pages、邮件通知都可关闭，关掉不影响本地记任务与提醒。

## 背景

这个项目最初是黑客松参赛作品。赛制要求「核心链路必须在指定 Agent 平台内完成、不可自建后端」，所以它的目录形态是 `.opencode/skills/ddl-guard/`，解析由平台 Agent 驱动、定时靠平台自动化。

比赛结束后已把它改成可独立运行的版本：浏览器 + 本地 Node 服务 + 可选 Supabase，不再依赖平台。后续计划是「保留内核、重写外壳」——把 `plan.mjs`、规则与知识库抽成 `core/`，界面换成 Next.js，桌面壳换成 Electron。

## 许可

仅用于课程与个人学习。第三方二进制（cloudflared）不随仓库分发，见 `ddl-guard/bin/README.md`。
