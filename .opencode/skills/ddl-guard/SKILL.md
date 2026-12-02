---
name: ddl-guard
description: 把用户主动复制的群通知、邮件、教务消息解析成结构化待办（任务名、截止时间、所需动作），写入任务库并生成多段提醒计划。默认由剪贴板捕获器自动触发（用户复制即入库，不需要说任何话）；用户也可手动说「记一下」「抓一下」或直接粘贴通知文本。
metadata:
  author: "叉歪叉"
---

# DDL Guard · 通知变待办

## 这个技能解决什么

大学生漏看 DDL，不是因为通知没发，而是因为通知长这样：

> 【教务处】各位同学注意：高等数学（下）第三章作业，请于下周三晚23:59前提交到学习通，逾期系统自动关闭，扣平时分5分。

人眼要读三遍才能提炼出「做什么、什么时候、交到哪」。这个技能把它变成一条能排序、能提醒、能追溯的任务。

## 红线（不可越过）

1. **只用用户主动提供或复制的文本**。不读取聊天记录、不抓群消息、不访问用户没给的内容。
2. **不编造日期**。换算不出来就留空，让用户补。宁可漏一个提醒，也不能给错的时间。
3. **不臆造任务**。原文没有的事，一个字都不加。纯公告、纯闲聊一律返回空数组。

## 规则、策略、知识放在哪

判断逻辑全部住在平台侧（Skill / references / 知识库），脚本只做搬运：

| 内容 | 位置 | 谁执行 |
|---|---|---|
| 抽取规则、时间换算口径、硬边界 | `references/extraction-rules.md` | Agent（引擎 A）或 `parse-deepseek.mjs`（引擎 B，只发不判断） |
| 提醒节点、护栏、无期任务策略 | `references/reminder-policy.md`（说明）+ `references/reminder-nodes.json`（数据） | Agent 按此决策，`tasks.mjs` 只读 json 执行 |
| 校历、提交渠道 | `knowledge/校历.md`、`knowledge/提交渠道.md` | Agent 查，换算优先级最高 |
| 「帮我开个头」的拆解规则 | `references/step-rules.md` | 面板 `/api/steps` 读它，模型走 `llm.mjs` |
| 任务体量（大任务 / 小动作）判定 | `references/shape-rules.md` | 面板 `/api/task` 建任务时判一次；`extraction-rules.md` 里也有同口径 |

**改规则改 md，不改代码。** 代码里搜不到任何「该不该提醒」「怎么换算日期」的句子。

## 模型从哪来（唯一出口）

所有模型调用都走 `scripts/llm.mjs`：连的是 DeepWorks 自带的模型网关（DeepFoundry / tokenhub），
凭证读 DeepWorks 运行时写下的 provider 配置，**仓库里不存任何厂商密钥，也不再直连 api.deepseek.com**。

| 场景 | 谁调 | 入口 |
|---|---|---|
| 抽取通知 | `parse-deepseek.mjs`（引擎 B） | `chat(..., { json: true })` |
| 面板「帮我开个头」 | `panel.mjs` | `POST /api/steps` |
| 面板建任务时判大小 | `panel.mjs` | `POST /api/task` → `makeShape()`（同一进程内） |
| 平台会话里直接判断 | Agent（引擎 A） | 平台自己的模型选择 |

用量控制：一句吐槽、倒排节点都**不单独调模型**——能在解析那一次里顺手做完的，就不开第二次。

## 来源怎么记

`clipd` 复制那一刻读一次前台窗口标题（只读标题，92ms），写进队列的 `src_app` / `src_window`。
面板把它显示成「📍微信 · 20:14 复制 · 原文前 15 字」，网址自动变链接——全部前端计算，不花 token。
**微信 PC 版拿不到群名**（Qt 自绘，窗口标题只有「微信」），所以群名只从原文里出现过的字样里取。

## 执行流程

### 第 1 步：拿到文本

**默认入口是剪贴板队列**：本地有个常驻捕获器（`clipd`）在抄剪贴板，每 400ms 一次，纯本地、不调模型。Agent 只负责取货和判断。

按顺序尝试：

1. **剪贴板队列（无人值守时的唯一入口）**

```powershell
node .opencode/skills/ddl-guard/scripts/clip.mjs ensure
node .opencode/skills/ddl-guard/scripts/clip.mjs drain --out .deepworks/tmp/inbox.json
```

- `ensure`：捕获器没跑就拉起来（幂等，每轮都调，相当于自愈）
- `drain`：取走所有待解析文本，并把队列归档到 `ddl-guard/data/archive/`；如果还没到用户设定的巡检间隔（`settings.json` 的 `intervalMinutes`），会输出空数组并跳过，**队列不会丢**
- **务必用 `--out` 写文件再用读文件工具读**：PowerShell 的 stdout 会把中文转码搞坏

2. 用户在消息里直接粘贴的文本 → 直接用；
3. 用户说「抓一下 / 剪贴板」→ 运行：

```powershell
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-Clipboard -Raw
```

4. 都没有 → 手动模式下问用户；**无人值守模式下直接安静结束**，不要提问。

### 第 2 步：判断是不是任务

纯公告（图书馆系统维护、放假通知）、纯闲聊、纯情绪 → 返回空数组，并告诉用户「这段里没有需要你动手的事」。

**宁可漏抽，也不要为了凑数硬编一条。** 一条错的提醒，比没有提醒更毁信任。

### 第 3 步：抽取

先确认「今天」是哪天：用当前系统日期，时区固定 `Asia/Shanghai`（UTC+8）。所有相对时间以它为基准换算。

| 规则 | 说明 |
|---|---|
| 一条消息多个任务 | 拆成多个对象，不要合并 |
| 相对时间 | 「下周三」「明晚」「本周五」「月底」必须换算成绝对时间 |
| 换算依据 | 先按自然语言常规理解；有校历知识库时以知识库为准 |
| 只给日期不给时间 | 默认当天 23:59，并在 `due_text` 保留原文 |
| 算不出来 | `due_at` 填 `null`，绝不猜 |
| 没有截止时间 | `due_at` 填 `null`，任务仍然保留 |
| 时间已过去 | 明显早于当前时间的历史通知，不要抽成待办 |
| 标题 | ≤20 字，动词开头（「提交」「报名」「领取」「回复」） |
| confidence | 0~1，对这条抽取的把握 |

### 第 4 步：生成 JSON

只输出一个 JSON 对象（不要 Markdown 代码块、不要解释文字）：

```json
{
  "source_text": "用户复制的整段原文",
  "tasks": [
    {
      "title": "提交高数第三章作业",
      "action": "在学习通提交第三章作业，逾期扣平时分5分",
      "due_text": "下周三晚23:59",
      "due_at": "2026-11-11T23:59:00+08:00",
      "confidence": 0.95
    }
  ]
}
```

- `source_text` 放**整段**原文（多条任务共用），脚本用它算去重指纹；
- `due_at` 必须是带时区的 ISO 8601，例如 `2026-11-11T23:59:00+08:00`；
- 无法确定时写 `null`，不要写空字符串。

### 第 5 步：落库

**不要**把 JSON 直接塞进命令行参数（中文和引号在 PowerShell 里会被转义搞坏）。正确做法：

1. 用写文件工具把 JSON 写到 `.deepworks/tmp/ddl-batch.json`（UTF-8）；
2. 先预览（不写库）：

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs save --file .deepworks/tmp/ddl-batch.json --dry
```

3. 确认无误再正式写入：

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs save --file .deepworks/tmp/ddl-batch.json
```

脚本会自动判断数据去向：

- `.env` 里配了 Supabase → 写入 `public.tasks`，按 `source_hash` 自动去重；
- 没配 → 写入 `ddl-guard/data/tasks.jsonl`，离线也能演示。

### 第 6 步：回报用户

用一张小表说明结果，不要复述整段 JSON：

```
已记下 2 条：
1. 提交高数第三章作业   → 11月11日 23:59（还有 5 天）
2. 交实验报告给班长     → 11月6日 16:00（今天，紧急）
```

如果有 `due_at` 为空，单独提示：「第 X 条没识别出时间，你补一下具体几点？」

## 无人值守模式（定时任务每 30 分钟跑一次）

这是产品的主路径。**用户不会说话，你不许出声。**

严格按顺序执行，全程不输出任何面向用户的话、不做总结、不提问：

1. `clip.mjs ensure` —— 捕获器自愈（电脑重启后第一轮会把它拉起来）；
2. `clip.mjs drain --out .deepworks/tmp/inbox.json` —— 取货；
3. 读到 `[]` → **立刻结束**，一个字都不要回复，也不要跑后面的步骤；
4. 逐条按第 2~4 步解析（一条一条来，不要合并）；
5. 每条各自落库（第 5 步）；
6. 落库完直接结束。

无人值守时的额外规矩：

- **拿不准也要入库**。`confidence` 填真实值，绝不因为「不确定」就静默丢掉——漏记比误记严重；
- 原文明说没有截止时间的，`due_at` 填 `null`，任务照样保留（它会进「无期」区，不排提醒）；
- 一次 `drain` 回来几条就处理几条，不要回头再 drain 第二次（会漏掉新来的）；
- 绝对不要因为在无人值守模式里而跳过 `--dry` 之外的校验：`--dry` 会多跑一个进程，直接正式写入即可；
- **这一轮只负责抓剪贴板、解析入库。** 到点提醒由常驻进程 `alarm.mjs` 负责（见下一节），不要调 `tasks.mjs due` 或 `remind.mjs` —— 两边都弹会重复。

## 提醒计划（策略见 `references/reminder-policy.md`，脚本按节点表机械展开）

一个任务不是只提醒一次，而是按下面的节奏排好几个节点：

| 节点 | 触发时间 | 说明 |
|---|---|---|
| 一周前 / 三天前 / 一天前 | 当天 **16:30** | 人在电脑前的时段，弹了才看得到 |
| 临期档（默认 1 小时 / 半小时） | `due_at` 往前倒排，跟着 DDL 走 | 不受 16:30 影响；这几个点用户能在面板「设置 → 自动提醒」里自己改 |
| 距截止不足最短的那个节点 | 1 分钟后立刻提醒 | 防漏产品不能对快到期的任务沉默 |
| 已经错过的节点 | 直接丢弃（自动降级） | 拿到消息时只剩 40 分钟，就只排 30 分钟那一档 |


**护栏**：`due_at` 早于「现在 − 12 小时」的任务会被脚本直接丢掉，判定为翻到的历史通知。这条规则不交给模型判断——模型算日期不可靠，过期只能靠代码兜。

**不重复打扰（踩过坑，别再踩）**：
- 点「完成」= 结案。`tasks.mjs done` 会把这条任务剩下的提醒节点全部标成已发，之后哪怕任务被改回待办也不会再炸出来。
- 同一只蟑螂只贴一次。`remind.mjs` 开窗前在 `ddl-guard/data/showing.json` 登记，`due` 看到任务正贴在屏幕上就跳过；正常关窗自动注销，被强杀则 20 分钟后失效。
- 已逾期的任务不 `replan`。否则会给它造一个「现在 + 1 分钟」的节点，重排一次弹一次。
- 怎么验：`tasks.mjs due --json --dry` 应该当场为空；把任务勾完成后，它的 `remind_plan` 里不应再留 `sent: false` 的节点。
- 同一轮好几件一起到点，仍然一件一件弹，但窗口顶部必须写清「第 N / M 件 · 下一件：xxx」。三个长得一样、都写着「还剩 XX 小时」的窗口连着弹，用户会以为同一条任务在重复提醒 —— 这个误解真实发生过，别回退。

**只改自己发出去的那几条**：`cmdSnooze` 追加节点、`rebuildPlan` 重建自动档时，都要保住别的节点（尤其是 `shape` / `custom` / `muted` 哨兵）。

## 提醒怎么弹出来（`alarm.mjs` 常驻调度）

**不要用定时任务去弹窗。** 定时任务按 30 分钟轮询，会带来两个必然的错位，用户会直接感觉到「这个程序很奇怪」：

- 任务 17:15 截止，`14:15` 那个节点只能等到 `14:30` 才被发现，永远偏 15 分钟；
- 「延后 15 分钟」实际要等下一个整半点，变成 15～45 分钟。

弹窗交给常驻进程 `alarm.mjs`：

```
每 60 秒 → tasks.mjs due --json --out alarm-q.json → 非空就起 remind.mjs --queue
```

- 精度从 30 分钟提到 1 分钟以内（实测 33 秒）
- 延后 15 分钟就是 15 分钟
- 纯脚本查库，不调用模型，不增加任何 API 消耗
- 独立进程，DeepWorks 关着也照弹

```bash
node .opencode/skills/ddl-guard/scripts/alarm.mjs --detach  # 后台启动，命令立刻返回（脚本/自动化里必须用这个）
node .opencode/skills/ddl-guard/scripts/alarm.mjs          # 前台常驻（手动调试，Ctrl+C 停）
node .opencode/skills/ddl-guard/scripts/alarm.mjs --dry    # 只检查、打印，不弹窗也不标记
node .opencode/skills/ddl-guard/scripts/alarm.mjs status   # 看是否在跑
node .opencode/skills/ddl-guard/scripts/alarm.mjs stop     # 停
```

**在脚本、自动化或定时任务里启动，必须带 `--detach`。** 直接 `node alarm.mjs` 是前台常驻进程，调用方的 shell 会一直等它退出——看到的现象就是「任务执行到一半卡住了、再也不返回」。`--detach` 会在后台另起一个进程、父进程立刻打印 pid 退出，调度照常跑。

开机自启：`scripts/alarm-start.vbs`（全 ASCII，用 `%USERPROFILE%` 展开路径，避免中文编码问题）复制到启动文件夹。日志在 `ddl-guard/data/alarm.log`，超过 256KB 自动改名。

**定时任务只负责抓剪贴板入库**，绝不能再调 `tasks.mjs due` / `remind.mjs`，否则和 alarm 各弹一次。

**去重**：指纹 = `sha256(去空白的原文 + 标题)`。只看原文不够（一条消息可能抽出 3 个任务），加上标题才能做到「同一条消息里的同一个任务」才算重复。

## 拉人监督（`supervise.mjs` + `tunnel.mjs` + `notify.mjs`）

任务卡片上的「拉人监督」：点一下，模型替用户写一段求助话，再配一个网页链接。对方点开就能看到「他承诺在几点前做完什么、现在进度多少」，不用装任何东西。到点还没做完，系统替他给监督人发一封邮件，标题就是「你的朋友又鸽了」。

链路：

```
面板按钮 → POST /api/supervise
           ├─ 模型写话（llm.mjs，失败退回模板，不许因此报错）
           ├─ 算进度：子任务完成比 > 步骤完成比 > 0%
           ├─ 生成 token，写进 remind_plan 的 supervise 哨兵
           └─ 返回 base + /s/<token>

对方打开 https://xxx.trycloudflare.com/s/<token>
           └─ panel.mjs 的只读口 47824 现算进度、现渲染 HTML
```

**六个绕不开的坑（都踩过了）**：

1. **不要把 HTML 传到 Supabase Storage**。它对 `.html` 一律强制 `Content-Type: text/plain`（公开桶防钓鱼的安全策略），浏览器只会把源码显示出来，四种上传写法都试过，全一样。所以监督页放在本机渲染、再套隧道。
2. **隧道必须和脚本解耦**。cloudflared 的输出如果接成父进程的管道，脚本就退不干净；脚本一旦超时被杀，隧道会被连坐。正确做法是让 cloudflared 自己写 `--logfile`，stdout 丢掉，`detached: true`，脚本只负责轮询日志文件里的地址然后退出。
3. **子进程一律带 `windowsHide: true`**。弹窗服务本身是 `detached + windowsHide` 隐藏启动的，它内部每次 `spawnSync` 调 `tasks.mjs`（读次数、写延后）如果没带这个选项，Windows 会新分配一个控制台，屏幕上就闪一下终端。`spawn / spawnSync / execFile / execFileSync` 全部要带；实测不带会多出 3 个终端窗口，带上为 0。
4. **校园网里要强制 `--protocol http2 --edge-ip-version 4`**。QUIC（UDP 7844）和 IPv6 经常被挡，症状极其误导人：域名分到了、DNS 也解析得动，但 Cloudflare 边缘一律回 530，日志刷 `Unauthorized: Tunnel not found` —— 看着像地址坏了，其实是连法被挡。加上这两个参数后立刻变成 `Registered tunnel connection`。Node 侧再配 `setDefaultResultOrder("ipv4first")`，否则 fetch 会先试 IPv6 卡到超时。
5. **刚建出来的域名有十几秒连不上，不是坏了**。实测约 10 秒内 `530 → 200`，所以探活得有耐心（本项目给 48 秒窗口）。但要认清另一种情况：`ENOTFOUND` 是域名根本没发布（NXDOMAIN），再等也没用 —— 短时间内连着建好几次隧道，Cloudflare 就会给这种域名，隔几分钟再试即可。脚本会把它单独认出来，连着三次就收手。
6. **要发出去的链接必须现场探活**。`tunnel.json` 里有地址只说明「当时建成过」：临时隧道重启即换址、被 Cloudflare 清掉也不会通知我们。所以 `publicBase()` 现在每次都会探一次（结果缓存 20 秒），探不通就退回本机只读口，并在面板弹窗里说清原因。把打不开的链接发给监督人，是这类产品里最难看的失败。

**只读口的安全边界**：47824 只认 `/s/<token>` 和 `/health`，`/api/*` 一律 404。公网暴露的是这一层，不是 47823 那个能完成任务、能删除的控制台。

## 提醒时刻的计算是纯函数，别把它揉回去

提醒时刻那一套算法（`buildRemindPlan` / `silentPlan` / `withNextFinal` / `snoozeTarget` / 勿扰放行）
住在 `scripts/plan.mjs`：**零 I/O、零数据库、零 CLI**。策略（远期几点提醒、临期提前多久、
宽限多久、勿扰放行哪两档）全部通过 `ctx` 参数注入，所以任何场景都能在测试里造出来。

```bash
node .opencode/skills/ddl-guard/scripts/plan.test.mjs    # 25 个场景，秒级跑完
```

为什么值得守住这条分界线：这套规则改得很频繁（临期档刚从 3h/2h/1h/30min 改成 1h/30min，
又加了用户自定义），而它一旦算错，表现是「该响的时候没响」或者「半夜连弹一串」——
这两种都不容易在开发时发现。揉在 `tasks.mjs` 里时，想验证「逾期 12 天该不该响」
只能真去建一条逾期任务跑一遍，跑完还可能污染库，于是干脆不测。

**改 `plan.mjs` 的规则时顺手加一个用例。** `tasks.mjs` 那边只留薄包装（把当前策略注入进去）
和副作用（存库、写文件、打印）。

**邮件**：`notify.mjs` 手写 SMTP（465 SSL / 587 STARTTLS，AUTH LOGIN），零第三方依赖。alarm 每 5 分钟跑一次 `notify check`，条件全部满足才发：过了承诺时间、任务还没完成、填了邮箱、`notified` 还是 false。发成功立刻盖 `notified: true`，保证只发一次。凭证在 `ddl-guard/.env` 的 `SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS`，没配就静默跳过（监督页照样能用）。

```bash
node .opencode/skills/ddl-guard/scripts/tunnel.mjs start    # 起公网隧道（已有可用地址则复用）
node .opencode/skills/ddl-guard/scripts/tunnel.mjs status
node .opencode/skills/ddl-guard/scripts/tunnel.mjs stop
node .opencode/skills/ddl-guard/scripts/notify.mjs test you@example.com   # 验邮件通道
```

**答辩口径**：quick tunnel 地址是临时的（重启就变），这是演示用；生产环境换成自有域名或 Edge Function 就行，接口和页面都不用改。

## 两个解析引擎（默认 A，可切 B）

| 引擎 | 谁来解析 | 什么时候用 |
|---|---|---|
| **A 平台模型（默认）** | DeepWorks Agent 自己读、自己抽 | 日常使用、决赛现场演示 |
| **B DeepSeek 直连** | 脚本调用 DeepSeek 原生 API | 平台排队/额度异常时的备用；想对比两家抽取质量 |

切换成本只有一条命令，不需要改任何业务逻辑。

### 用引擎 B 的完整流程

```powershell
# 1) 把通知存成 UTF-8 文本文件（或用 --text 直接传）
#    注意：不要用 > 重定向，PowerShell 默认写 UTF-16，脚本会读不了

# 2) 解析，结果写到 JSON 文件
node .opencode/skills/ddl-guard/scripts/parse-deepseek.mjs --file .deepworks/tmp/notice.txt --out .deepworks/tmp/ddl-batch.json

# 3) 落库（和引擎 A 完全一样）
node .opencode/skills/ddl-guard/scripts/tasks.mjs save --file .deepworks/tmp/ddl-batch.json
```

**用引擎 B 时，Agent 仍要负责校验**：日期有没有算错、有没有把「本周五」错当成下周五、有没有把公告抽成任务。脚本只出 JSON，判断权始终在 Skill 手里。

## 回归样本

`ddl-guard/cases/` 里有 6 条样本（`caseN.txt` 是输入，`caseN.out.json` 是当时的正确输出）：

| 样本 | 考察点 |
|---|---|
| case1 | 一条教务通知里两个任务，含「本周五」「明天中午」 |
| case2 | 接龙报名 + 活动时间，干扰信息有红包文案 |
| case3 | 口语化时间「这周五下班前」 |
| case4 | **纯公告，期望空数组**（对抗样本，曾经翻车） |
| case5 | 一条消息四件事，其中一件没有截止时间 |
| case6 | 真实群消息 237 字，四个任务 |

改了抽取规则或提示词后，**至少跑一遍 case4 和 case6**。case4 能过，说明不会瞎编；case6 能过，说明真实文本扛得住。

## 常用命令

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs list --limit 10
node .opencode/skills/ddl-guard/scripts/tasks.mjs due      # 扫描到点的提醒
node .opencode/skills/ddl-guard/scripts/tasks.mjs replan   # 补算提醒计划
node .opencode/skills/ddl-guard/scripts/tasks.mjs delete <id>

node .opencode/skills/ddl-guard/scripts/clip.mjs ensure              # 拉起居剪贴板捕获器
node .opencode/skills/ddl-guard/scripts/clip.mjs status              # 它在跑吗 + 队列几条
node .opencode/skills/ddl-guard/scripts/clip.mjs drain --out x.json  # 取货（解析用）
node .opencode/skills/ddl-guard/scripts/clip.mjs stop                # 关掉
node .opencode/skills/ddl-guard/scripts/clip.mjs settings            # 看设置和运行状态
node .opencode/skills/ddl-guard/scripts/clip.mjs set intervalMinutes 60
node .opencode/skills/ddl-guard/scripts/clip.mjs set capture false   # 暂停监听

node .opencode/skills/ddl-guard/scripts/remind.mjs --queue x.json --detach   # 弹蟑螂（队列）
```

`due` 是「防漏」的心脏：定时任务每次跑一遍它，有输出就说明该打扰用户了。
扫过的节点会被标记为已发送，不会重复弹。

**弹窗只是催，不是记账。** 蟑螂页只有两个按钮：
「我这就去做」= 进入**承诺静默期**（`tasks.mjs promise`）；
「延后」= 15 分钟后再弹，**一条任务最多延 2 次**（`tasks.mjs snooze`，超过上限直接报错，除非带 `--no-count`）。
两者都**不会把任务划进已完成**。任务要真正结束，只能在面板卡片上点「完成」（`/api/action` → `tasks.mjs done`）。
这样用户「只是关掉窗口」和「真的做完了」就是两件事。

**承诺静默期：点了「现在就去做」之后，用户说「别烦我」就真的别烦。**

- `remind_plan` 里所有没发的提醒节点全部标成已发——后面到点的客观档位、自定义提醒一律不响，不补炸；
- 挂一个 `kind:"promise"` 哨兵（`sent:true`，不参与排期、不算提醒条数）；
- 再挂唯一一条 `kind:"final"` 节点，时间钉在 **DDL 前 1 小时**；承诺时已经不足 1 小时的，1 分钟后立刻进入；
- final 那次**不可延后、不可再承诺**：服务端对 `snooze` / `ack` 都回 `lockReason:"final"`，页面上只剩一个「去面板标记完成」；
- final 弹完每 10 分钟重挂一条，直到任务在面板被完成或放弃，**勿扰也拦不住它**；
- final 窗口不设 15 分钟自动关闭，关了会被拽回来（`showing.json` 每 5 分钟续期，避免巡检再开一只）。

提醒是**双轨**的：客观节点由系统倒排，主观延后只能小幅滑动。

| 轨道 | 规则 | 谁说了算 |
|---|---|---|
| 客观节点 | 远期 7/3/1 天前固定在 16:30；临期按 DDL 倒排 3h / 2h / 1h / 30min | `references/reminder-nodes.json` |
| 自动降级 | 创建时已过掉的档位直接跳过，只排还来得及的；连 30min 档都排不上就 1 分钟后立刻提醒 | `buildRemindPlan()` |
| 主观延后 | 每次 15 分钟，且**绝不越过下一个客观节点**，也不越过 DDL（由 `snoozeTarget()` 夹住） | `tasks.mjs snooze` |
| 最终拦截 | 距 DDL 不足 30 分钟：延后彻底消失，只留「现在就去做」，不看延过几次 | `lockReason()` |

**大任务被拆开后，提醒权交给小任务。** 综合大任务拆成子任务（`tasks.mjs subtasks --parent <id>`）后，
父任务的 `remind_plan` 会被清空，不再自己弹；每个小任务按自己的 `due_at` 独立排节点、独立延后、独立锁死。
弹窗标题写成 `大任务·小任务`（父名一行小字，子任务名一行大字），截止时间显示的是**子任务的**截止。
面板上父任务卡继续做总览（「还差 N 个」），延后按钮变灰成「小任务管」；硬延父任务会被 `cmdSnooze` 拒绝。
细节见 `references/split-rules.md` 的「拆完之后，谁负责提醒」。

延后的态度是递进的：
第 1 次弹窗只说「收到，不要忘了做噢～」，第 2 次变成「你又拖？🙄」，
第 3 次**按钮消失**——弹窗只剩一个加粗放大的「现在就去做」，配一句「🚨不许拖延！赶紧滚去干活！」，
连右上角那个倒计时关闭键也藏起来了。进入最后 30 分钟时更直接：「🚨不到 30 分钟就截止了，赶紧交！」
面板上那条任务的按钮同时变灰（次数满显示「已拖满」，临期显示「该交了」），防止绕过限制。

**想延后，先交一道题。** 第 1 次点「延后」要算对一道一位数加减乘除，第 2 次要算对两位数；
额度用光后（或已进最后 30 分钟）只剩「现在就去做」，但必须先算对一道三位数才能进入承诺静默期。
最后一小时那条 final 不再出题——延后和承诺两个入口都直接关掉。题目由 `remind.mjs` 的 `/challenge` 出、
`/action` 判，答错换一道，同一道题不能反复试，所以在控制台直接 POST 也绕不过去。
出题保证整除、不出现负数；乘除的另一个数固定 1 位，避免「两位数 × 两位数」变成罚站。
面板上的「拖 15 分钟」不做题，但**照样烧一次额度**：先面板拖一次、再在弹窗里延后，弹窗里出的就是两位数题；
弹窗开着的时候在面板拖满了，下一次取题会立刻按库里的真实次数判锁死（`/challenge` 与 `/action` 都先 `syncMeta`）。

**窗口关不掉。** Alt+F4、点关闭、任务管理器结束 Edge，都只是让服务端重启一次窗口：
`remind.mjs` 监听浏览器进程退出，1.2 秒后重新打开，`/state` 里的 `reopened` 计数加一，
页面会把「第 N 次被拽回来」写在底部。只有 `/action` 真的成功（延后成功、或锁死时答对三位数）才会 `shutdown` 收工。
唯一防不住的是直接结束 node 进程本身——那是操作系统层面的特权，不在这个技能的边界内。
弹窗启动时会用 `tasks.mjs meta <id>` 把已延次数和 DDL 读回来，所以从队列起还是 `--id` 直接起，判断都算得准。

**勿扰是「暂停」，不是「延后」。** 面板右上角「勿扰」可选时长（默认 3 小时，5 分钟 ~ 24 小时）：
期间到点的普通提醒节点直接标记已发、不弹窗，**解禁时不补炸**；
唯一放行的是「距截止 40 分钟」「距截止 5 分钟」两档，每个任务各一次（进入时已不足 40 分钟的，第一轮先补一条）。
只对**还没到截止**的任务生效：已经逾期的任务不在这两档里补发，否则一开勿扰就会把一堆过期任务当成「剩 0 分钟」全炸出来。
状态写在本地 `ddl-guard/data/dnd.json`（不进库），命令行等价：
`tasks.mjs dnd` 看状态、`tasks.mjs dnd --minutes 120` 开启、`tasks.mjs dnd --off` 结束。

迟到超过 6 小时的提醒（应用关了几天再打开）不逐条弹，合并成一条「你不在的时候错过了 N 条」汇总。

## 卡片上的 AI 动作：一颗主按钮，另一个收进 ⋯

每张卡最多只有**一个** AI 主按钮，另一个折叠在 `⋯` 里 —— 两个并排既挤又互相抢注意力。

主按钮给谁，看任务**建库时**被判成的体量（`shape`）：

| 体量 | 判据 | 主按钮 | ⋯ 里 |
|---|---|---|---|
| `big` 大任务 | 要「做完一整个东西」：作业、报告、论文、设计、方案、PPT、复习备考、写/改/整理/翻译 | ⏱️ 帮我排工期 | 🚀 帮我开个头 |
| `small` 小动作 | 跑个流程、说一句话：提交、交材料、报名、缴费、打卡、预约、取快递、回复、确认 | 🚀 帮我开个头 | ⏱️ 帮我排工期 |

判定从哪来：

1. **剪贴板进来的任务**：解析模型在同一次调用里多产出一个 `shape` 字段（`references/extraction-rules.md` 的「任务体量」），零额外成本；
2. **面板手动加的任务**：`POST /api/task` 先调一次 `makeShape()`（规则 `references/shape-rules.md`）；模型最多等 2.5 秒，超时就用规则兜底入库，不让用户对着一个不动的按钮干等；
3. **兜底**：模型失败、老数据没判过 → `tasks.mjs guessShape()` 规则现算（`normalize()` 里也会补写节点），卡片永远有主按钮。

手动新建的每一条都算新任务：`source_hash` 写成 `manual:<uuid>`。库里 `source_hash` 是唯一索引，如果沿用「标题算 hash」，同名任务（哪怕那条已经完成或删掉）会被剪贴板那套「同一消息重复」的去重逻辑静默吞掉——用户看到「记下了」，刷新就没了。同理，`/api/task` 真返回「已保存 0 条」时必须报错，不能当成功。

判错的方向是有意为之：**拿不准一律 `small`**。判成大任务会让主动作变成「排工期」，一按就拆出一堆子任务还改掉提醒权，代价远大于判小。

存储：`remind_plan` 里的哨兵节点 `{kind:"shape", value:"big|small", at:"0001-01-01T00:00:00.000Z", sent:true}`。
钉在公元 1 年 + 已发，所以永远排最前、不会响、不算提醒条数 —— **零 schema 变更**。
凡是要数提醒条数、挑「下一次」的地方都得用 `isReminder()` 过滤（面板的 `renderRemind`、`habitHTML` 也已排除 `kind==="shape"`）。

能力不够时会自动降级，不会出现点了没反应的按钮：

- 没有截止时间 → 排不了工期，主按钮只剩「开个头」；
- 已经拆过 3 步（`steps` 有内容）→ 不再给「开个头」，主按钮换成「排工期」；
- 已经是父任务（有子任务）或本身是子任务 → 整行 AI 动作都不显示。

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs shape <id>                 # 看判定（顺便给规则结果）
node .opencode/skills/ddl-guard/scripts/tasks.mjs shape <id> --value big     # 手改
```

## 周期性任务（每天 / 每周）

面板左侧「周期性任务」页管的是「反复要做的事」：背单词、跑步、每周交实验报告。
它和普通待办的区别只有一条：**做完不消失，自己滚到下一轮**。

```powershell
node .opencode/skills/ddl-guard/scripts/tasks.mjs habit --json '{"title":"背单词","time":"21:30","repeat":"daily"}'
node .opencode/skills/ddl-guard/scripts/tasks.mjs habit --json '{"title":"交实验报告","time":"17:00","repeat":"weekly:3"}'
node .opencode/skills/ddl-guard/scripts/tasks.mjs habit --json '{"title":"跑步","time":"21:30","repeat":"weekly:5x3"}'
```

| 字段 | 取值 | 说明 |
|---|---|---|
| `repeat` | `daily` | 每天，做完滚到明天同一时间 |
| | `weekly:1`~`weekly:7` | 每周一 ~ 每周日（1=周一，7=周日） |
| | `weekly:5x3` | 每周五起，**这周要做 3 次**（`x` 后面是次数，1~7） |
| | `weekly` | 每 7 天（锚定建档那天的星期几，老数据用这个） |
| `time` | `HH:mm` | 北京时间，不填按 21:30 |

**打卡**（`tasks.mjs done <id>`）只把这一轮标成做完：
- 每天 / 每周一次：`streak` 连续轮数 +1，隔一轮没做重置成 1（每周留一天容错）
- 每周 ×N：`streak` 改记「这周已经做了几次」，跨周自动归零；同周可以点 N 次，点满后再点被拒
- 每周 ×N 还没做满时，下一次提醒 = 下一个提醒时刻（当天还没到就是今天，过了就是明天），
  不会傻等到下个星期几；做满后滚回下个星期几
- `remind_plan` 立刻滚到下一轮 —— 今天打过的卡，今晚不会再响一次

**没有强提醒**：每天/每周的任务只有一条温和卡片，不生成 chase 节点，也不弹全屏题。
（每周要完成几次时靠「每天同一时间提一次」推进，比给周期任务设提前量讲得通。）
`tasks.mjs edit --repeat-chase` 会直接报错，`/api/edit` 也不再接受 `repeat_chase`。

**不吃普通任务那套规则**：不参与 7/3/1 天倒排，不占「待办」卡片数，逾期也不会掉进「已逾期」栏，
只在周期性任务页里按「每天」「每周」两组排；面板按钮写「今天做了 / 本周做了 / 本周做了 1/3」。
同标题 + 同频次 + 同时间只允许有一件（手抖点两次不会出现两条「背单词」）。

## 改默认提醒节奏（设置里的「自动提醒」）

上面那套「临期档」不是写死的：面板「设置 → 自动提醒」里，用户自己挑几个点（提前多久提醒），
存进本机 `data/settings.json` 的 `remindOffsets`，从此**作为默认节点**排给之后所有任务。

- 出厂默认是 **1 小时 / 半小时**两个点（不是早期设计的 3h/2h/1h/30min 四个）
- 可选常见点一键加：15 分钟 / 30 分钟 / 1 小时 / 2 小时 / 3 小时 / 6 小时 / 12 小时 / 1 天；也能自己填 5 分钟 ~ 7 天
- **改完立刻重排所有未完成任务的自动档**，否则用户改完发现半天没动静，会以为没生效
- 重排只碰自动档：自己加的提醒（`custom`）、拉人监督、承诺静默期一律不动；拆过的大任务仍然静默

```bash
node tasks.mjs prefs                              # 看现在用的是哪几个点
node tasks.mjs prefs --set "180,60,30"            # 设成 3 小时 / 1 小时 / 半小时
node tasks.mjs prefs --reset                      # 回到出厂默认（1 小时 / 半小时）
node tasks.mjs prefs --replan                     # 不改设置，只按当前节点把老任务重排一遍
```

取值优先级：用户设的 → `references/reminder-nodes.json` 的 `nearNodes` → 代码里的兜底。

## 一句话说时间（全站唯一一份解析）

所有要填时刻的地方——任务截止、某一步截止、提醒节点、备忘/待处理转任务、设置里的四档与盘点时间——都只给一个输入框，直接说人话：

「周五晚上七点半」「明晚八点」「三天后」「11 月 25 日 17:30」「这周内」「提前两小时」「两小时后」

中文分数也认：**「七点四十五」「十一点二十」「七点零五」「九点三十七」**。不要只用整点半点去测——`cnNum` 里「十一」曾经被读成 10，这类坑用 `when.test.mjs` 的分数用例兜着。

- 解析器只有一份：`scripts/when.mjs`（`parseWhen`；`parseWhenSmart` 现在只留给脚本兜底，页面走 `understand.mjs`）。面板和提醒窗口都走它，页面里不再各写一套正则。
- 单独试一句：`GET http://127.0.0.1:47823/api/when?raw=周五晚上七点半&mode=due`。
- 认不出来就明说没听懂并给示例，绝不猜——`过几天`、`尽快`、`下周找时间` 一律拒绝。
- 写了具体日子却已经过去：给出落点并标「已经过去了」，提交时拦下，不静默顺延。
- 只写「周五」而本周五已过：顺延到下周，并把顺延后的真实时刻说出来。
- 「提前两小时」锚的是这条任务的截止；没有截止就直说「这条还没有截止时间」，不退化成「现在 + 2 小时」。
- 本地词表认不出时就问模型，问的是 `scripts/understand.mjs`——它跟剪贴板那条链用的是**同一份** `references/extraction-rules.md`（`{{NOW}}` 运行时替换）+ `knowledge/校历.md`，不是什么第二套正则。结果带 `by_model`，界面写「这次是模型读的」。
- 面板「加一条」把**整句**交给 `POST /api/parse` → `understand(text, {want:"task"})`，一次问全：标题、详细说明、截止、核对项、追杀分钟。本地只作超时兜底（`stripSayTime` + `parseWhen`）。`SAY_TIMEOUT_MS` 是唯一预算，`attempts:1` 把延迟锁死，不叠第二次超时。
- 提交时前端只发原句（`say`），**不要**在浏览器里先算一个 `due_at` 传上去——那会覆盖掉后端的正确结果。「再补充」里手填的截止/追杀/核对项由前端合并进预览状态，后端不再重算。
- 校历是硬事实来源：「第 13 周周五」→ 11-27，「第 14 周周二」→ 12-01，「期末考试前一周」→ 12-06。已经在过去的周次（如「第 11 周周一」）照实落成过去时刻并提示，不静默顺延。

## AI 与监督（详情页这两块）

### 卡住了，让 AI 开个头

- 「给我 3 个起步步骤」= `POST /api/steps`：只出文字，不建任务。规则在 `references/step-rules.md`（每条 20 字以内、动词开头、第一条一分钟能做完）。结果缓存在 `tasks.steps` 和 `data/steps.json`，点「换一组」才带 `force` 重想。
- 「拆成带提醒的小任务」= `POST /api/subtasks`：按 `references/split-rules.md` 从截止时间倒推，建 2~5 条子任务，各自写 `due_at`、各自走四档提醒；父任务退成进度总览。已经拆过会返回 `cached`，要重排带 `force`（删掉没做完的，做完的留着）。
- 模型判断这件事不该拆（没有截止、一次就能做完）时，会直接说「不像需要拆的大任务」——这不是故障，界面按提示显示，不弹错误。

### 拉个人盯着你

- 详情页只有两个输入框：怎么称呼对方、对方邮箱。填完点「发送监督邀请」= `POST /api/supervise`，返回 token 和公网链接 `SUPERVISE_BASE/#t=<token>`。
- 那个链接是公网页面（Cloudflare Pages），用 Supabase 的 publishable key 调 `supervise_view` RPC 读进度，不依赖隧道，对方不用装任何东西；页面 30 秒自动刷新。
- 改称呼 / 邮箱是「保存」，token 不变——已经发给对方的链接不会失效。撤销只摘 `remind_plan` 里的 `supervise` 哨兵，任务本身不动。
- 过了截止还没勾，alarm 每 5 分钟会跑一次 `notify.mjs`，给监督人发一封邮件（Brevo 或 SMTP 都行），`notified` 标记保证只发一次。
- 大任务填的监督对全部小任务一起生效；点进某一步单独填，只作用那一步，撤掉后回到「跟整件事一样」。

## 追杀时刻（每条任务能单独设）

- 设置页那个 `chase`（`ddl-guard/data/settings.json` 的 `chase.enabled` / `chase.minutes`）是**全局默认**，管所有没单独设过的任务。
- 每条任务自己的追杀时刻就在它 `remind_plan` 里那个 `chase` 节点：`{kind:"chase", minutes, at, sent}`；再加 `custom:true` 表示「这条单独设过」，`disabled:true` 表示「这条不弹」。
- 单条改：`tasks.mjs chase <id> --minutes 120 | --at ISO | --reset | --off`，面板走 `POST /api/chase`。
- 全局改：`tasks.mjs chase-default --minutes N | --on | --off`，面板走 `POST /api/settings {chase:{...}}`；改完只重定追杀节点，温和节点不动（不会把发过的提醒重新武装一遍）。
- 重排（`mergeV2`）只沿用带 `custom` 的旧值，其余一律取全局默认 —— 「单独设定优先于全局」就是靠这个标记落地的。
- 加任务时说「提前三小时追杀我」，`/api/parse` 返回 `chase_minutes`，跟着 `/api/task` 落成这条的 `custom` 追杀时刻。

## 提交前核对（`checks`）

- 每条任务最多 3 条客观核对项，和标题、说明一起由「加一条」的模型产出：标题只放核心内容，说明放核心+细节，核对项只放「漏一个就白做」的硬条件（命名格式、份数、交到哪、要不要手写、带什么）。
- 库里没有这一列，落在 `ddl-guard/data/checks.json`（key 是任务 uuid）。`GET /api/checks` 一次返回全部，`POST /api/checks {id,checks}` 覆盖一条，删任务时一起删。
- 有核对项的任务点「完成」先弹「这些都对了吗？」：取消 = 保持未完成，确认 = 真正写 done。没有核对项的不弹。
- 勾选状态存浏览器 localStorage（`ddg_chk`），key 用 uuid —— 数字 id 每次刷新都会重排，别拿它当键。

## 自己设提醒时间（可以设好几条）

面板里点「提醒」，就是一句话输入 + 几个快捷说法：

- 上面是你自己加的（时间 + 备注 + 「×」删除），下面是自动倒排出来的
- 中间一行写一句话（「明晚八点」「提前两小时」「周五 17:30」），下面实时显示落成几点；写不写备注都行，点「加一条」立刻就进库
- 底部「先不要自动提醒」= 关掉自动倒排，只按你设的时间响；按钮随之变成「恢复自动提醒」
- 卡片按钮会显示条数（`提醒 · 2`），免得忘了自己设过

命令行等价（人也能直接敲）：

```bash
node tasks.mjs remind <id>                                  # 看当前所有提醒
node tasks.mjs remind <id> --add "明晚八点" --label "交前再看一眼"   # 口语或 ISO 都行
node tasks.mjs remind <id> --del "明晚八点"            # 只删自己加的（1 分钟容差）
node tasks.mjs remind <id> --auto off                        # 关自动
node tasks.mjs remind <id> --auto on                         # 恢复自动（已响过的不重弹）
node tasks.mjs remind <id> --reset                           # 一键回到默认自动提醒
```

几条硬规则：

| 规则 | 说明 |
|---|---|
| 详情页显示的就是库里的 | 任务详情里那几行「手动」直接来自 `remind_plan` 的 `custom` 节点，加 / 删都在库里，刷新不丢；点「×」删的是真节点 |
| 多条并存 | 想加几条加几条，同一分钟只允许一条 |
| 存储 | 复用 `remind_plan`：自定义节点 `kind:"custom"`，关自动用一个 `kind:"muted"` 哨兵，**不动数据库结构** |
| 不会被吞 | `replan` 重建时保留自定义节点和「自动已关」状态；拆解父任务时也只清自动档、留你亲手加的 |
| 到点照样弹 | 和自动档完全一样弹蟑螂，弹窗提示语就是你写的备注 |
| 不豁免护栏 | 延后照样 2 次、最后 30 分钟照样锁死——自建提醒不能用来绕过规则 |
| 过去的时间 | 拒绝（`这个时间已经过去了`），避免一加就炸 |
| 听不懂 | 拒绝并给示例（`没听懂这个时间：过几天 · 试试…`），不猜 |

## 改内容 / 改时间（大任务和它底下的每一段都能改）

模型抽错了、截止时间临时改了、小任务拆得不对——这些都不该逼人去命令行。两个入口：

- **小任务**：每段行尾悬停出现「✎」，点开就是那一段的内容和时间；同一行的「提醒时间」按钮直达上面那套。
- **大任务 / 单独一件**：卡片操作区「改内容」。
- 弹窗里点「提醒时间」会接到已有那套（加一条 / 删 / 关自动），不重做一遍。

命令行等价：

```bash
node tasks.mjs edit <id> --title "换成这个说法"
node tasks.mjs edit <id> --due "2026-11-20T10:00"     # 不写时区按北京时间
node tasks.mjs edit <id> --due-clear                  # 拿掉截止时间
```

**改截止时间 = 提醒跟着重排**，这是这个功能的重点。按顺序判：

| 情况 | 提醒怎么办 |
|---|---|
| 普通任务 | 自动档按新时间重排；用户自己加的（`custom`）、拉人监督都留着且时间不动 |
| 大任务还带着没做完的小任务 | 仍然是「容器」，排完继续静默，提醒仍归小任务 |
| 点过「现在就去做」的 | 承诺**不作废**：保留 `promise` 哨兵，只按新时间重挂最后一小时 |
| 把时间清空 | 自动档关掉（`muted` 哨兵），用户自己设的留着 |

顺带清掉 `due_text`：截止时间是人手改的，模型原来抽的那句「第十二周交」就没用了，留着两边会打架。
全流程零 schema 变更，老库新库都能直接跑。

## 失败处理


| 情况 | 处理 |
|---|---|
| Supabase 报 401/403 | 多半是用了 anon key；换 service_role / secret key |
| `relation "public.tasks" does not exist` | 没执行建表 SQL，去 SQL Editor 跑 `ddl-guard/supabase/schema.sql` |
| `column ... does not exist` | 表是旧版，重跑同一份 schema.sql，它会自动补齐字段 |
| 模型返回的不是合法 JSON | 重新抽一次；仍失败就手工改 JSON，别硬塞 |
| 网络超时 | 告诉用户「现在写不了库」，把 JSON 存在本地，稍后补 |

## 边界（答辩时可直接引用）

- 不做后台监听、不读聊天记录、不申请高权限；
- 不替用户做决定，只把「什么时候该做什么」摆到台面上；
- 时间换算以校历知识库为最高依据，其次才是语言习惯；
- 模型可替换，判断逻辑不锁定在某一家身上。
