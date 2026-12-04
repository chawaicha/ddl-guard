# DDL Guard · 捏住那只虫子

> 一个给大学生用的「防漏」日程管家：复制一条群通知，它替你记下来；到点先用温和卡片提醒，再不动手，就让一只全屏蟑螂拦住你。

DDL Guard 解决的不是「记不住」，而是**「看到了、当时没处理、后来忘了」**。它把「消息 → 任务 → 提醒 → 动手」压缩成一次复制，并用「追杀时刻」把「该开始了」变成一次躲不掉的物理事件。

## 老师 / 第一次运行

1. 安装 **Node.js ≥ 20.6**（Windows 10/11）。项目**没有 npm 依赖**，不需要 `npm install`。
2. 把仓库整个复制下来后，双击：

```
tools\start-demo.bat
```

它会写入 4 条演示任务并启动面板；浏览器没自动打开就手动访问 `http://127.0.0.1:47823`。

3. 不用配置任何 key 也能看大部分功能：任务、复制解析、提醒、追杀、完成/回收站/备忘、AI 起步步骤与拆任务（无模型 key 时使用本地模板兜底）。
4. 演示数据第一条大约 **3 分钟后**会弹全屏追杀；关闭那个黑色命令行窗口就能停止面板和提醒。
5. 监督邮件和云端同步是**可选增强**：需要把你自己的 `ddl-guard/.env` 配好（参考 `.env.example`）；不配时监督模块会明确显示“不可用”，不会假装成功。
6. 紧急停止提醒：在 `ddl-guard\data\` 下建一个空文件 `remind-stop`。

完整的逐项测试清单、无 key/有 key 的差异、监督和邮件的配置步骤，见 [TEACHER_GUIDE.md](TEACHER_GUIDE.md)。

![今天](docs/screenshots/01-today.png)

## 这是什么

- **两条录入口**：复制群消息后 **几秒内**自动解析成任务（本地 `clipd.ps1` 捕获 + `clip-worker.mjs` 即时消费，不依赖平台定时任务）；复制到的聊天/链接/代码/验证码会先在本地被筛掉，不建任务。或者用一句口语（「周五下午交实验报告，提前两小时提醒我」）直接记一条。
- **分档提醒**：远期在 16:30 温和提醒；临期按「截止前 6 小时 / 3 小时 / 1 天 / 3 天」倒排；四档的数量/单位/时刻可在设置里全局改，也可以一键关闭。任务详情里还能一键关闭这一条的全部提醒（自动 + 手动），或逐档关掉某一个自动节点；追杀时刻仍由它自己的开关控制。22:00–07:00 不打扰，顺延合并后的节点按实际剩余时间显示（04:00 的 6h 档顺延到 07:00 会标成「3 小时后截止」）。
- **追杀时刻**：每条任务可以设「截止前 N 分钟」，到点还没完成，就弹出关不掉的全屏页，唯一出口是「现在就去做」。窗口被强行关掉会重开；但连续闪退会熔断（2 秒内闪退一次就停，最多重开 3 次），避免 Edge 自身崩溃时无限弹窗。
- **大任务拆解**：把「一次坐不完」的事拆成 2–5 段，每段有自己的截止和提醒。
- **拉人监督**：生成一个只读链接给朋友，到点没完成会给他发邮件（可选）。
- **本地或云端**：任务可以只存在本机 JSON，也可以接 Supabase；AI 默认直连 DeepSeek。

| 温和提醒 / 盘点 | 追杀时刻（全屏） |
|---|---|
| ![盘点](docs/screenshots/09-digest.png) | ![追杀](docs/screenshots/10-roach.png) |

## 架构

```
浏览器（app/assets/app）        index.html + app.js + api.js
    │  HTTP 127.0.0.1:47823
    ▼
app/scripts/panel.mjs           本地 HTTP 服务：页面 + /api/*（只做转发与校验）
    │  子进程
    ▼
app/scripts/tasks.mjs           任务读写、提醒计划、状态机
app/scripts/plan.mjs            零 I/O 的提醒时刻纯函数（有测试）
    │
    ▼
Supabase（可选） 或  ddl-guard/data/tasks.jsonl（本地模式）

app/scripts/alarm.mjs  ── 每 60 秒 ──▶ tasks.mjs due ──▶ remind.mjs（温和卡片 / 追杀全屏）

app/scripts/clipd.ps1  ── 每 400ms ──▶ data/queue.jsonl
app/scripts/clip-worker.mjs（面板内，每 600ms）──▶ POST /api/task ──▶ tasks.mjs save
```

- 规则不写在代码里：抽取、拆解、提醒策略都在 `app/references/*.md`。
- 模型调用只有一个出口：`app/scripts/llm.mjs`，默认 `https://api.deepseek.com` + `deepseek-chat`；没有 key 就退回规则解析。
- 提醒时刻计算是纯函数：`app/scripts/plan.mjs` + `app/scripts/tests/`，可以离线验证。

## 快速开始

**要求**：Windows 10/11（弹窗部分依赖 Edge；命令行与页面本身是跨平台的）、Node.js ≥ 20.6。项目**没有 npm 依赖**，不需要 `npm install`。

两种运行模式：

- **配置模式**：有 `ddl-guard/.env`（Supabase + 模型）→ 任务写 Supabase，AI 直连你配的模型。双击根目录 `start.bat`。
- **本地模式**：没有 `.env` → 任务写 `ddl-guard/data/tasks.jsonl`；`tools\start-demo.bat` 会强制本地（`DDLG_OFFLINE=1`），不碰云端。

### 0. 30 秒看效果（不用配任何 key）

```powershell
node tools/seed-demo.mjs
node app/scripts/panel.mjs
```

`seed-demo.mjs` 会写入 4 条演示任务。第一条 10 分钟后截止，按追杀规则会被压到「现在 + 3 分钟」，所以打开面板后 3 分钟左右就能看到全屏追杀页，不用干等。
Windows 也可以直接双击 `tools\start-demo.bat`（= 灌数据 + 起面板）。

如果双击闪退（个别 Windows 的换行/权限问题），在仓库根目录依次运行：

```powershell
node tools/seed-demo.mjs
node app/scripts/panel.mjs
```

### 1. 零配置看数据（本地模式）

不创建 `.env` 时，任务会写到 `ddl-guard/data/tasks.jsonl`：

```powershell
node app/scripts/tasks.mjs list
```

新建一条（先写一个 UTF-8 的 `batch.json`）：

```json
{"tasks":[{"title":"提交实验报告","due_text":"明天下午5点","due_at":"2026-12-03T17:00:00+08:00","confidence":0.9}]}
```

```powershell
node app/scripts/tasks.mjs save --file batch.json
```

### 2. 打开面板

```powershell
node app/scripts/panel.mjs
```

浏览器打开 `http://127.0.0.1:47823`。面板启动时会自动把提醒守护进程 `alarm.mjs` 拉起来。

### 3. 提醒与追杀

```powershell
node app/scripts/alarm.mjs --detach   # 后台常驻，每 60 秒检查一次
node app/scripts/alarm.mjs status
node app/scripts/tasks.mjs due --dry  # 只看这一轮该提醒谁，不弹窗
```

到点的温和提醒会开一个右下角小窗；到「追杀时刻」会开全屏页，必须点「现在就去做」并算对一道三位数才会关闭。**完成只能在面板勾选**，弹窗不代表完成。

### 4. AI 解析（直连 DeepSeek）

在 `ddl-guard/.env` 里加三行，所有 AI 入口（记一条、拆解、开个头、体量判定、监督文案）都会走这里：

```
DDLG_LLM_BASE=https://api.deepseek.com
DDLG_LLM_MODEL=deepseek-chat
DDLG_LLM_KEY=sk-你的key
```

也可以不改 `.env`，启动前用环境变量传同样三个值。没配时，面板「记一条」会退回本地规则解析（标题、时间仍可用），不会报错中断。

### 5. 云端模式（Supabase）

1. Supabase SQL Editor 执行 `ddl-guard/supabase/schema.sql`；
2. 复制 `ddl-guard/.env.example` 为 `ddl-guard/.env`，填 `SUPABASE_URL` 与 `SUPABASE_SERVICE_ROLE_KEY`；
3. `node app/scripts/tasks.mjs list` 能列出任务即成功；
4. 之后双击根目录 `start.bat`，所有新增/修改都走 Supabase，不再写本地 JSON。

想临时回到本地（例如演示、测试），启动前设置 `DDLG_OFFLINE=1`，或直接双击 `tools\start-demo.bat`。

> `service_role` key 只在本机脚本里用，绝不要放进任何前端页面。监督页是另一套：`ddl-guard-supervise/` 用 publishable key + 数据库函数 `supervise_view`。先生成前端配置，再按该目录的 `sql/supervise_view.sql` 建函数：
>
> ```powershell
> cd ddl-guard-supervise
> node build.mjs     # 读取 ../ddl-guard/.env，生成 public/config.js
> ```

## 开发隔离（不污染正式任务）

开发阶段想「新任务只在开发面板出现」，用 `tools\start-dev.bat`：

- 端口 `47825`，不占正式面板的 `47823`；
- `DDLG_OFFLINE=1`：任务只写本机 `ddl-guard/data/tasks.jsonl`，不碰 Supabase；
- `DDLG_NO_POPUP=1`：不启动 alarm，不弹任何提醒。

正式面板仍然用 `start.bat` / `47823` / `.env` 里的 Supabase，两边任务互不可见。

注意：**不要从同一个文件夹同时开两个面板**——`queue.jsonl`、`keep/conf`、`settings` 是同一份，剪贴板可能被两边抢。要同时开，把仓库复制一份到 `ddlg-dev`，在副本里跑 `start-dev.bat`。

## 紧急停止

- 在 `ddl-guard/data` 里新建一个空文件 `remind-stop`：所有提醒、追杀、重开都会停止；删掉这个文件就恢复。
- 或者启动前设置 `DDLG_NO_POPUP=1`：面板和巡检照常跑，但**不弹任何提醒**（适合调试或不想被打断时）。

## 目录

```
app/                            应用本体
  scripts/                      tasks / plan / panel / alarm / remind / llm ...
  assets/app/                   面板与三种窗口
  references/                   抽取 / 拆解 / 提醒 / 体量 / 起步步骤规则
  context/                      校历、提交渠道（本校事实，本地 md）
  workspace.mjs                 找仓库根：同时有 app/ 和 ddl-guard/ 的那一层
ddl-guard/                      建表 SQL、.env.example、运行数据（data/ 不提交）
ddl-guard-supervise/            监督人只读页（Cloudflare Pages + Supabase RPC，可选）
start.bat                       配置模式启动（有 .env 就走 Supabase + 直连模型）
tools/start-demo.bat            本地演示启动（强制本地 JSON，不碰云端）
tools/seed-demo.mjs             写入 4 条演示任务
docs/screenshots/               界面截图
```

## 测试

```powershell
node app/scripts/plan.test.mjs
node app/scripts/tests/plan.v2.test.mjs
node app/scripts/tests/when.test.mjs
```

`plan.mjs` 是零 I/O 的纯函数，测试不需要数据库、不需要网络。

## 已知限制

1. **弹窗是 Windows 专属**：全屏追杀用 Edge kiosk，窗口定位用 PowerShell。命令行与网页本身跨平台。
2. **AI 解析依赖模型 key**；没有 key 时只走规则兜底。
3. **前端是「原型 + 适配层」**：`app.js` 保留原型结构，`api.js` 负责接后端。备忘、待确认、核对项已经能持久化，但落在本机 `data/*.json`，不随 Supabase 跨设备；待确认里点「对方收到了」会同时补进「已完成」。
4. **自动提醒档位可改**：设置页可以改四档的数量/单位/天档时刻，也可以一键关闭；改完会重排所有未完成任务。盘点时间同样可改。
5. **可选服务**：Supabase、Cloudflare Pages、邮件通知都可关闭，关掉不影响本地记任务与提醒。

## 背景

这个项目最初是黑客松参赛作品。比赛结束后，它被重构成一个独立应用：浏览器 + 本地 Node 服务 + 可选 Supabase + 直连 DeepSeek，不再依赖任何平台的目录结构、登录态或调度器。代码全部住在 `app/`，`ddl-guard/` 只放运行数据与配置。

## 许可

仅用于课程与个人学习。第三方二进制（cloudflared）不随仓库分发，见 `ddl-guard/bin/README.md`。
