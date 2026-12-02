# DDL Guard 自动化测试

```bash
npm test                                  # 在 .opencode/skills/ddl-guard/ 下
# 等价于：
node --test "scripts/**/*.test.mjs"
```

跑完应当是 **0 fail**，另有若干 `todo`（已知缺陷，见文末）。

## 沙箱：测试绝不碰真实数据

`ddl-guard/data/` 是真实任务库，一个字节都不该被测试改动。隔离方式是整棵树复制：

```
<临时目录>/                                  ← 临时的「工作区根」
  .opencode/skills/ddl-guard/                ← 从真实技能目录复制来的副本
  ddl-guard/data/                            ← 空的，测试自己往里放
```

之所以复制整棵树就够，是因为 `tasks / clip / remind / panel / alarm / notify` 六个脚本
都靠「脚本目录上溯四层 = 工作区根」来找数据目录。副本的上四层就是临时目录，
所以脚本自然只看得见沙箱里的数据 —— **生产代码里没有任何测试专用分支**。

另外每次 spawn 子进程都会抹掉 `SUPABASE_URL / SUPABASE_KEY / SUPABASE_SERVICE_ROLE_KEY`
（`fault.test.mjs` 里两个测试例外：它们**故意**指向 `127.0.0.1:9`，用来验证「库连不上」的行为）。

验证没污染真实目录：

```bash
node -e "import('./scripts/tests/helpers/sandbox.mjs').then(m => console.log(m.hashDir(m.REAL_DATA)))"
```

## 测试清单

| 文件 | 覆盖的风险 | 单独跑 |
|---|---|---|
| `scripts/plan.test.mjs` | 提醒时刻计算（纯函数）：逾期静音、合并补发、承诺后重挂、勿扰放行 | `node scripts/plan.test.mjs` |
| `scripts/tests/due.contract.test.mjs` | **`due --json` 的字段契约**（它是 alarm 的唯一输入口）、空库、`--dry` 不写盘、due.lock 并发/陈旧锁、showing 去重 | `node scripts/tests/due.contract.test.mjs` |
| `scripts/tests/store.test.mjs` | save 的去重 / 12h 护栏 / 清洗（60 字、confidence 夹紧）/ 脏输入整批失败；done / snooze 上限 / promise / delete 连带子任务 / list --json | `node scripts/tests/store.test.mjs` |
| `scripts/tests/pipeline.test.mjs` | 端到端：剪贴板队列 → `clip drain` 归档 → 落库 → `due` 产出弹窗队列；BOM、坏 JSON、10 万字符源文 | `node scripts/tests/pipeline.test.mjs` |
| `scripts/tests/time.test.mjs` | 时区、跨年、闰年、月末、幂等、畸形 `remind_plan` | `node scripts/tests/time.test.mjs` |
| `scripts/tests/remind.test.mjs` | 弹窗状态机（HTTP 级）：`/state`、锁定原因、门禁答题、一次性题重放、final 拒绝、队列推进、`--selftest` | `node scripts/tests/remind.test.mjs` |
| `scripts/tests/panel.api.test.mjs` | 面板 API：`/api/tasks`、未知 action、非法 id（`../`、超长、换行）、只读口只暴露 `/health` 与 `/s/<token>` | `node scripts/tests/panel.api.test.mjs` |
| `scripts/tests/fault.test.mjs` | 库连不上、`.cols.json` / `settings.json` 损坏、`tasks.jsonl` 夹坏行、库文件只读 | `node scripts/tests/fault.test.mjs` |

## 时钟钉死

- `tasks.mjs due` 认 `--now "YYYY-MM-DD HH:mm"`（北京时间）→ 所有 due 断言都钉在这个参数上。
- 纯函数直接传 `nowMs`。
- **注意**：`save` / `done` / `snooze` / `promise` 与 `clip.mjs` / `remind.mjs` / `panel.mjs`
  **都不认 `--now`**（内部写死 `Date.now()`）。这些地方用「绝对日期（2020 / 2030）」构造输入，
  或由程序现算时间戳，不写「明天」这类模糊相对值。

## 已知缺陷（`test.todo`）

这些是**测试写出来了、但当前实现不满足**的断言。不是测试写错，是代码的坑，登记在此不静默跳过。

| 缺陷 | 现象 | 原因猜测 | 影响 |
|---|---|---|---|
| `toIso` 依赖进程本地时区 | `toIso("2026-11-11 23:59")` 在 `TZ=Asia/Shanghai` 下得 `T15:59:00Z`，`TZ=UTC` 下得 `T23:59:00Z`，差 8 小时 | `plan.mjs` L112 用 `new Date(value)`；带空格且不带时区的字符串走 V8「按本地时区解释」的分支；同文件 `parseUserTime` 特意补了 `+08:00`，`toIso` 没有 | 用户机器时区不是北京时间时，`save` 的截止时间会静默偏移 |
| `withShape` 不接受畸形计划 | `withShape([null, 7], "big")` 抛 `Cannot read properties of null (reading 'localeCompare')` | `plan.mjs` L290 排序时直接取 `a.at`，没先过滤 null / 非对象 | 手工编辑过的 jsonl、老数据里的脏节点会让这里炸 |
| `fmtLocal` 不兜非法时间 | `fmtLocal("不是时间")` 返回字符串 `"Invalid Date"` | `plan.mjs` L99-108 只对假值兜底，非空但解析不了的值会走到 `toLocaleString()` | 面板上可能显示「Invalid Date」而不是「无截止」 |
| 监督页正例未覆盖 | 无法验证 `GET /s/<正确 token>` 只渲染该任务 | 需要可用的 Supabase 数据；沙箱里连不上库 | 只读口只能测到 404 与「不泄漏」 |

前三条都在 `scripts/plan.mjs`，修的时候记得同步 `time.test.mjs` 里对应的 `todo`。
