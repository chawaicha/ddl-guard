/**
 * save 与状态机测试：去重、护栏、清洗、done / snooze / promise / delete / list。
 *
 * 常量全部从源码与策略文件读出（行号注明），不要凭印象写概数：
 *   tasks.mjs L81   MAX_PAST_HOURS   = POLICY.maxPastHours   (reminder-nodes.json: 12)
 *   tasks.mjs L88   MAX_SNOOZE       = 2
 *   tasks.mjs L143  SNOOZE_MINUTES   = POLICY.snoozeMinutes  (reminder-nodes.json: 15)
 *   tasks.mjs L144  LOCK_BEFORE_MINUTES = POLICY.lockBeforeMinutes (reminder-nodes.json: 30)
 *   tasks.mjs L229  FINAL_BEFORE_MINUTES = 60
 *   tasks.mjs L285  title.slice(0, 60)
 *
 * 关于时钟：save / done / snooze / promise 内部用的是 Date.now()，**不认 --now**
 * （--now 只对 due 生效）。所以护栏与状态机的时间用绝对日期（2020 / 2030）构造，
 * 需要「相对现在」的地方用 Date.now() 现算，避免写下任何当前时刻的假设。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { makeSandbox } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(() => s.destroy());

const MAX_PAST_HOURS = 12;
const MAX_SNOOZE = 2;
const SNOOZE_MINUTES = 15;
const LOCK_BEFORE_MINUTES = 30;
const FINAL_BEFORE_MINUTES = 60;
const TITLE_MAX = 60;

// 绝对时间：2030 必然在未来，2020 必然早于 now-12h，与运行日期无关
const FAR_FUTURE = "2030-01-01T00:00:00.000Z";
const FAR_PAST = "2020-01-01T00:00:00.000Z";

const iso = (ms) => new Date(ms).toISOString();
const inHours = (h) => iso(Date.now() + h * 3600e3);

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

/** 存一批（走真实 CLI），返回结果 */
const save = (rows, extra = []) => s.run("tasks.mjs", ["save", "--file", s.writeBatch(rows), ...extra]);

/** 一条已经躺在库里的任务（绕过 save，直接写 jsonl，方便精确构造） */
function seedTask(over = {}) {
  return {
    id: "t1",
    title: "写论文提纲",
    action: null,
    due_at: inHours(5),
    due_text: null,
    remind_plan: [
      { kind: "shape", value: "big", at: "0001-01-01T00:00:00.000Z", label: "大任务", sent: true },
      { kind: "1h", at: iso(Date.now() + 4 * 3600e3), label: "1 小时后截止", sent: false },
    ],
    confidence: 0.9,
    source_text: "通知原文",
    source_hash: "hash-t1",
    status: "pending",
    snooze_count: 0,
    ...over,
  };
}

/* ================= 去重 ================= */

test("去重：同 source_text + 同 title 存两次，第二次 skipped，库里仍只有 1 条", () => {
  const rows = [{ title: "交实验报告", source_text: "群里说周五交实验报告", due_at: FAR_FUTURE }];

  const first = save(rows);
  assert.equal(first.code, 0);
  assert.match(first.stdout, /已保存 1 条/);
  assert.equal(s.readTasks().length, 1);

  const second = save(rows);
  assert.equal(second.code, 0);
  assert.match(second.stdout, /跳过 1 条重复/, "第二次必须识别为重复");
  assert.equal(s.readTasks().length, 1, "库里不许出现第二条");
});

test("去重：同 source_text 但标题不同 -> 两条都留下", () => {
  save([{ title: "交报告", source_text: "同一段原文" }]);
  save([{ title: "顺带打印", source_text: "同一段原文" }]);
  assert.equal(s.readTasks().length, 2, "一条消息里的两件事应当各存一条");
});

/* ================= 护栏 ================= */

test(`护栏：截止早于 now-${MAX_PAST_HOURS}h 的历史通知被丢掉，库里 0 条`, () => {
  const r = save([{ title: "去年的通知", due_at: FAR_PAST }]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /护栏拦下 1 条/);
  assert.equal(s.readTasks().length, 0, "历史通知不该入库");
});

test("护栏 --dry：能看到「被护栏拦下」的提示，且库里一个字节都不写", () => {
  const r = save([{ title: "去年的通知", due_at: FAR_PAST }], ["--dry"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /被护栏拦下 1 条/);
  assert.equal(s.exists("tasks.jsonl"), false, "--dry 不许建库文件");
});

/* ================= 脏输入 ================= */

test("脏输入：某条缺 title -> 整体失败退出，库文件保持原样（不许写一半）", () => {
  // 先放一条好的进去，证明失败不会把它冲掉
  save([{ title: "已有任务", due_at: FAR_FUTURE }]);
  const before = s.readText("tasks.jsonl");

  const r = save([
    { title: "这条是好的", due_at: FAR_FUTURE },
    { action: "没有标题" },
  ]);

  assert.equal(r.code, 1, "缺 title 必须让整批失败");
  assert.match(r.stderr, /缺少 title/);
  assert.doesNotMatch(r.stderr, /at\s+\S+\.mjs:\d+/, "不许把调用栈喷出来");
  assert.equal(s.readText("tasks.jsonl"), before, "失败后库文件必须一字不差");
  assert.equal(s.readTasks().length, 1);
});

test("脏输入：整个 batch 不是 JSON -> 报错退出，库不变", () => {
  const r = s.run("tasks.mjs", ["save", "--json", "{这不是 JSON"]);
  assert.equal(r.code, 1);
  assert.equal(s.readTasks().length, 0);
});

/* ================= 清洗 ================= */

test(`清洗：标题超过 ${TITLE_MAX} 字被截断`, () => {
  const long = "超".repeat(80);
  save([{ title: long, due_at: FAR_FUTURE }]);
  const row = s.readTasks()[0];
  assert.equal(row.title.length, TITLE_MAX, `落库标题必须恰好 ${TITLE_MAX} 字`);
  assert.equal(row.title, "超".repeat(TITLE_MAX));
});

test("清洗：confidence 超出 [0,1] 被夹紧，非数字回落到 0.5", () => {
  save([
    { title: "太自信", due_at: FAR_FUTURE, confidence: 5 },
    { title: "太悲观", due_at: FAR_FUTURE, confidence: -1 },
    { title: "乱写", due_at: FAR_FUTURE, confidence: "abc" },
  ]);
  const byTitle = Object.fromEntries(s.readTasks().map((r) => [r.title, r.confidence]));
  assert.equal(byTitle["太自信"], 1);
  assert.equal(byTitle["太悲观"], 0);
  assert.equal(byTitle["乱写"], 0.5);
});

test("清洗：due_at 给一个解析不了的字符串 -> 整批报错（现行行为，非静默降级）", () => {
  // 注意：这与「解析不了就置 null 继续」的期望不同 —— toIso 是严格抛错的（plan.mjs L110-117）。
  // 这条断言锁的是**现状**，缺陷清单里已单列。
  const r = save([{ title: "时间说不清", due_at: "下周三" }]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /不是合法时间/);
  assert.equal(s.readTasks().length, 0, "整批失败，不写半条");
});

test("清洗：due_at 缺省/空串 -> null 且能正常入库（没有截止时间也是合法状态）", () => {
  save([
    { title: "没有截止时间", due_at: null },
    { title: "空字符串截止", due_at: "" },
  ]);
  const rows = s.readTasks();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].due_at, null);
  assert.equal(rows[1].due_at, null);
  // 没有 due_at 就没有提醒计划（但不许崩）
  assert.deepEqual(rows[0].remind_plan.filter((n) => n.kind !== "shape"), []);
});

/* ================= shape ================= */

test("shape：显式传 big -> 计划里有 shape 哨兵", () => {
  save([{ title: "随便什么事", due_at: FAR_FUTURE, shape: "big" }]);
  const row = s.readTasks()[0];
  const node = row.remind_plan.find((n) => n.kind === "shape");
  assert.ok(node, "必须写入 shape 哨兵");
  assert.equal(node.value, "big");
});

test("shape：不传就按标题猜（「写/整理/准备」偏大任务，「交个截图」偏小动作）", () => {
  save([
    { title: "写论文提纲", due_at: FAR_FUTURE },
    { title: "交个截图", due_at: FAR_FUTURE },
  ]);
  const byTitle = Object.fromEntries(
    s.readTasks().map((r) => [r.title, (r.remind_plan.find((n) => n.kind === "shape") || {}).value])
  );
  assert.equal(byTitle["写论文提纲"], "big");
  assert.equal(byTitle["交个截图"], "small");
});

/* ================= done ================= */

test("done：状态变 done、done_at 有值、未发的提醒节点全部结清", () => {
  s.writeTasks([seedTask()]);
  const r = s.run("tasks.mjs", ["done", "t1"]);
  assert.equal(r.code, 0);
  const row = s.readTasks()[0];
  assert.equal(row.status, "done");
  assert.ok(row.done_at, "done_at 必须有值");
  assert.ok(!Number.isNaN(Date.parse(row.done_at)));
  assert.ok(row.remind_plan.filter((n) => n.kind !== "shape").every((n) => n.sent), "结案后不该残留未发节点");
});

test("done：大任务还有没做完的小任务时被拒", () => {
  s.writeTasks([seedTask({ id: "p1" }), seedTask({ id: "k1", parent_id: "p1", title: "画流程图" })]);
  const r = s.run("tasks.mjs", ["done", "p1"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /还有 1 个小任务没做完/);
  assert.equal(s.readTasks().find((x) => x.id === "p1").status, "pending", "被拒后状态不许变");
});

test("done：重复点幂等，状态不会二次翻转", () => {
  s.writeTasks([seedTask()]);
  s.run("tasks.mjs", ["done", "t1"]);
  const first = s.readTasks()[0];
  const r2 = s.run("tasks.mjs", ["done", "t1"]);
  assert.equal(r2.code, 0, "重复完成不该报错");
  const second = s.readTasks()[0];
  assert.equal(second.status, "done");
  assert.equal(s.readTasks().length, 1, "不许变成两条");
  assert.ok(Date.parse(second.done_at) >= Date.parse(first.done_at));
});

test("done：id 不存在 -> 报错退出", () => {
  s.writeTasks([seedTask()]);
  const r = s.run("tasks.mjs", ["done", "不存在"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /没找到 id/);
});

/* ================= snooze ================= */

test("snooze：可以反复设置提醒，v2 里不再有次数上限", () => {
  s.writeTasks([seedTask()]);

  for (let i = 1; i <= 3; i++) {
    const r = s.run("tasks.mjs", ["snooze", "t1", "--minutes", String(SNOOZE_MINUTES)]);
    assert.equal(r.code, 0, `第 ${i} 次设置提醒应当成功：${r.stderr}`);
    assert.match(r.stdout, /已设置提醒/);
  }

  const nodes = s.readTasks()[0].remind_plan.filter((n) => n.kind === "snooze");
  assert.equal(nodes.length, 3, "每次都会追加一条 snooze 节点");
});

test(`snooze：新节点落在 ${SNOOZE_MINUTES} 分钟之后`, () => {
  s.writeTasks([seedTask({ due_at: inHours(5) })]);
  const before = Date.now();
  const r = s.run("tasks.mjs", ["snooze", "t1", "--minutes", String(SNOOZE_MINUTES)]);
  const after = Date.now();
  assert.equal(r.code, 0, r.stderr);

  const row = s.readTasks()[0];
  const node = row.remind_plan.filter((n) => n.kind === "snooze").pop();
  assert.ok(node, "应当追加一条 snooze 节点");
  const at = Date.parse(node.at);
  assert.ok(at >= before + (SNOOZE_MINUTES - 1) * 60e3, "至少往后挪了一整段");
  assert.ok(at <= after + SNOOZE_MINUTES * 60e3 + 5000, `不得超过 ${SNOOZE_MINUTES} 分钟`);
  assert.equal(row.status, "snoozed");
});

test("snooze：提醒时刻不能晚于追杀时刻", () => {
  s.writeTasks([seedTask({ due_at: inHours(5) })]);
  const late = new Date(Date.now() + 5 * 3600e3).toISOString();
  const r = s.run("tasks.mjs", ["snooze", "t1", "--at", late, "--mode", "manual"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /早于追杀时刻/);
});

/* ================= promise ================= */

test("promise：只把追杀节点标成已发，其它节点不动（v2）", () => {
  s.writeTasks([seedTask({ due_at: inHours(5), remind_plan: [
    { kind: "chase", minutes: 60, at: iso(Date.now() + 4 * 3600e3), label: "追杀时刻", sent: false },
    { kind: "custom", at: iso(Date.now() + 2 * 3600e3), label: "自己加的", sent: false },
  ] })]);

  const r = s.run("tasks.mjs", ["promise", "t1"]);
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);

  const plan = s.readTasks()[0].remind_plan;
  assert.equal(plan.find((n) => n.kind === "chase").sent, true, "追杀节点标成已发");
  assert.equal(plan.find((n) => n.kind === "custom").sent, false, "自建提醒不受影响");
});

/* ================= delete ================= */

test("delete：父任务被删时连带删掉子任务，不留孤儿", () => {
  s.writeTasks([
    seedTask({ id: "p1", title: "课程设计" }),
    seedTask({ id: "k1", parent_id: "p1", title: "画流程图" }),
    seedTask({ id: "k2", parent_id: "p1", title: "写文档" }),
    seedTask({ id: "other", title: "无关任务" }),
  ]);

  const r = s.run("tasks.mjs", ["delete", "p1"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /连同 2 个小任务/);

  const left = s.readTasks();
  assert.equal(left.length, 1);
  assert.equal(left[0].id, "other");
  assert.ok(!left.some((x) => x.parent_id === "p1"), "不许留下指向空 id 的孤儿");
});

test("delete：id 不存在时不报错，只是说一声", () => {
  s.writeTasks([seedTask()]);
  const r = s.run("tasks.mjs", ["delete", "没有这个"]);
  assert.equal(r.code, 0, "删除不存在的 id 不算异常");
  assert.match(r.stdout, /没找到这条 id/);
  assert.equal(s.readTasks().length, 1);
});

/* ================= list ================= */

test("list --json：stdout 是纯 JSON，提示语不许混进来", () => {
  s.writeTasks([seedTask({ id: "a" }), seedTask({ id: "b", title: "另一件", source_hash: "h2" })]);
  const r = s.run("tasks.mjs", ["list", "--json"]);
  assert.equal(r.code, 0);
  const arr = JSON.parse(r.stdout); // 混进任何中文提示都会在这里抛
  assert.ok(Array.isArray(arr));
  assert.equal(arr.length, 2);
});

test("list --json：空库输出 []，不是「暂无未完成任务。」", () => {
  const r = s.run("tasks.mjs", ["list", "--json"]);
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), []);
});
