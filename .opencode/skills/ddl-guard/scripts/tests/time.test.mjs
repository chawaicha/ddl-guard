/**
 * 时区与日期边界（纯函数层，直接 import plan.mjs，不开子进程）。
 *
 * 这里只测「跟日期有关、最容易在跨年/闰月出错」的地方。
 * 每条都用固定的 nowMs，不依赖运行时钟。
 */
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildRemindPlan,
  dndHits,
  fmtLocal,
  isPromised,
  isReminder,
  normalizeOffsets,
  planMeta,
  rebuildPlan,
  shapeOf,
  silentPlan,
  snoozeTarget,
  superviseOf,
  toIso,
  withShape,
  withNextFinal,
} from "../plan.mjs";
import { SKILL_SRC } from "./helpers/sandbox.mjs";

const PLAN_URL = pathToFileURL(join(SKILL_SRC, "scripts", "plan.mjs")).href;
const HOUR = 3600e3;

/** 取某个 kind 的提醒节点 */
const nodeOf = (plan, kind) => (plan || []).find((n) => n.kind === kind);

/** 在指定 TZ 下解析一个不带时区的字符串，看 toIso 给出什么 */
function toIsoUnder(tz, value) {
  const code = `import(${JSON.stringify(PLAN_URL)}).then((m) => process.stdout.write(m.toIso(${JSON.stringify(value)}, "due_at", 0)));`;
  const r = spawnSync(process.execPath, ["-e", code], {
    env: { ...process.env, TZ: tz },
    encoding: "utf8",
    timeout: 20000,
  });
  return (r.stdout || "").trim();
}

/* ================= 已知缺陷：toIso 依赖进程本地时区 ================= */

test.todo("toIso 对不带时区的字符串应当与进程时区无关（当前会随 TZ 漂移 8 小时）", () => {
  // 现象：toIso("2026-11-11 23:59") 在 TZ=Asia/Shanghai 下给出 ...T15:59:00.000Z，
  //       在 TZ=UTC 下给出 ...T23:59:00.000Z —— 两条时刻差了 8 小时。
  // 原因猜测：toIso 内部用 new Date(value)（plan.mjs L112）。带空格、不带时区的
  //       "YYYY-MM-DD HH:mm" 不是 ISO 格式，V8 走的是「按本地时区解释」的 fallback 分支。
  //       同文件的 parseUserTime 特意补了 "+08:00"（plan.mjs L123-127），toIso 没有。
  // 影响：save 的 due_at / deadline 都经 toIso。用户机器时区若不是北京时间，
  //       整条任务的截止时间会静默偏移 —— 不报错，只是提醒在错误的时刻响。
  const shanghai = toIsoUnder("Asia/Shanghai", "2026-11-11 23:59");
  const utc = toIsoUnder("UTC", "2026-11-11 23:59");
  assert.equal(shanghai, utc, `同一字符串在不同时区解析出了不同时刻：${shanghai} vs ${utc}`);
});

test("对照：parseUserTime 有时区补偿，所以它不随 TZ 漂移", () => {
  const code = (tz) =>
    `import(${JSON.stringify(PLAN_URL)}).then((m) => process.stdout.write(m.parseUserTime("2026-11-11 23:59")));`;
  const run = (tz) =>
    (spawnSync(process.execPath, ["-e", code(tz)], {
      env: { ...process.env, TZ: tz },
      encoding: "utf8",
      timeout: 20000,
    }).stdout || "").trim();

  const shanghai = run("Asia/Shanghai");
  const utc = run("UTC");
  assert.equal(shanghai, "2026-11-11T15:59:00.000Z");
  assert.equal(utc, "2026-11-11T15:59:00.000Z", "parseUserTime 不依赖进程时区");
});

/* ================= 跨年 ================= */

test("跨年：2027-01-03 截止，7 天档落在 2026-12-27 16:30（北京）", () => {
  const now = Date.parse("2026-12-01T00:00:00.000Z");
  const due = "2027-01-03T15:59:00.000Z"; // 北京 2027-01-03 23:59
  const plan = buildRemindPlan(due, now);

  assert.equal(nodeOf(plan, "7d").at, "2026-12-27T08:30:00.000Z", "7 天档必须跨过年关");
  assert.equal(nodeOf(plan, "3d").at, "2026-12-31T08:30:00.000Z");
  assert.equal(nodeOf(plan, "1d").at, "2027-01-02T08:30:00.000Z");
  assert.deepEqual(
    plan.map((n) => n.kind),
    ["7d", "3d", "1d", "1h", "30m"]
  );
});

/* ================= 闰年 ================= */

test("闰年：2028-03-03 截止，7 天档落在 2028-02-25（2028 二月有 29 天）", () => {
  const now = Date.parse("2028-02-01T00:00:00.000Z");
  const due = "2028-03-03T15:59:00.000Z"; // 北京 2028-03-03 23:59
  const plan = buildRemindPlan(due, now);
  assert.equal(nodeOf(plan, "7d").at, "2028-02-25T08:30:00.000Z");
});

test("闰年对照：同样写法在平年（2026-03-03）会落在 02-24", () => {
  const now = Date.parse("2026-02-01T00:00:00.000Z");
  const due = "2026-03-03T15:59:00.000Z";
  const plan = buildRemindPlan(due, now);
  assert.equal(nodeOf(plan, "7d").at, "2026-02-24T08:30:00.000Z");
});

/* ================= 月末 ================= */

test("月末：2026-03-01 截止，7 天档落在 2026-02-22（平年二月只有 28 天）", () => {
  const now = Date.parse("2026-02-01T00:00:00.000Z");
  const due = "2026-03-01T15:59:00.000Z"; // 北京 2026-03-01 23:59
  const plan = buildRemindPlan(due, now);
  assert.equal(nodeOf(plan, "7d").at, "2026-02-22T08:30:00.000Z");
});

/* ================= DDL 当天早于 16:30 ================= */

test("DDL 当天早于 16:30：远期档不许排在过去", () => {
  // 北京 2026-11-25 10:00 截止；7 天前 16:30 早已过去，不该被排出来
  const now = Date.parse("2026-11-24T00:00:00.000Z"); // 北京 11-24 08:00
  const due = "2026-11-25T02:00:00.000Z"; // 北京 11-25 10:00
  const plan = buildRemindPlan(due, now);

  for (const n of plan) {
    assert.ok(
      Date.parse(n.at) > now || n.kind === "now" || n.kind === "late",
      `节点 ${n.kind} 排到了过去：${n.at}`
    );
  }
  assert.equal(nodeOf(plan, "7d"), undefined, "已经过去的 7 天档不该出现");
});

test("DDL 就在 20 分钟后：排 now 档而不是静默", () => {
  const now = Date.parse("2026-11-25T01:40:00.000Z"); // 北京 09:40
  const due = "2026-11-25T02:00:00.000Z"; // 北京 10:00，还剩 20 分钟
  const plan = buildRemindPlan(due, now);
  assert.equal(nodeOf(plan, "now").at, "2026-11-25T01:41:00.000Z", "1 分钟后立刻提醒");
});

/* ================= 幂等 ================= */

test("rebuildPlan 连续调用两次结果完全一致（不累积节点）", () => {
  const row = {
    due_at: "2026-12-01T02:00:00.000Z",
    remind_plan: [
      { kind: "custom", at: "2026-11-30T00:00:00.000Z", label: "自己加的", sent: false },
      { kind: "7d", at: "2026-11-24T08:30:00.000Z", label: "旧的自动档", sent: false },
    ],
  };
  const now = Date.parse("2026-11-20T00:00:00.000Z");
  const a = rebuildPlan(row, now);
  const b = rebuildPlan({ ...row, remind_plan: a }, now);
  assert.equal(a.length, b.length, "重建不该越滚越多");
  assert.deepEqual(a, b, "同样输入必须得到同样输出");
  // 自己加的那条要活着，且只有一条
  assert.equal(a.filter((n) => n.kind === "custom").length, 1);
});

test("withShape 不会积累 shape 哨兵", () => {
  let plan = withShape([], "big");
  plan = withShape(plan, "small");
  plan = withShape(plan, "big");
  assert.equal(plan.filter((n) => n.kind === "shape").length, 1);
  assert.equal(shapeOf(plan), "big");
});

/* ================= 脏 remind_plan：所有导出函数都不许崩 ================= */

const DIRTY = [null, undefined, "一段字符串", 42, {}, [{ at: null }], [null, 7]];

test("remind_plan 是 null / 字符串 / 数字 / 畸形数组时，导出函数一律不崩", () => {
  for (const dirty of DIRTY) {
    const row = { due_at: "2026-12-01T02:00:00.000Z", remind_plan: dirty };
    assert.doesNotThrow(() => planMeta(dirty), `planMeta(${JSON.stringify(dirty)})`);
    assert.doesNotThrow(() => isPromised(dirty));
    assert.doesNotThrow(() => superviseOf(dirty));
    assert.doesNotThrow(() => shapeOf(dirty));
    assert.doesNotThrow(() => withNextFinal(dirty, 0));
    assert.doesNotThrow(() => silentPlan(dirty));
    assert.doesNotThrow(() => rebuildPlan(row, Date.parse("2026-11-20T00:00:00.000Z")));
    assert.doesNotThrow(() => (Array.isArray(dirty) ? dirty : []).filter(isReminder));
  }
});

test.todo("withShape 应当容忍含 null 的畸形 remind_plan（当前会崩）", () => {
  // 现象：withShape([null, 7], "big") 抛
  //   "Cannot read properties of null (reading 'localeCompare')"
  // 原因猜测：plan.mjs L290 的排序 `[node, ...rest].sort((a, b) => a.at.localeCompare(b.at))`
  //   直接对元素取 .at，没有先过滤掉 null / 非对象。tasks.mjs 自己写进库的计划不含 null，
  //   但手工编辑过的 jsonl、老数据、或别的工具写入的脏节点会让这里炸。
  assert.doesNotThrow(() => withShape([null, 7], "big"));
});

test("silentPlan 出来的计划里没有自动档（只有 muted 哨兵 + 亲手设的）", () => {
  const out = silentPlan([
    { kind: "7d", at: "2026-11-24T08:30:00.000Z", sent: false },
    { kind: "custom", at: "2026-11-30T00:00:00.000Z", label: "我加的", sent: false },
  ]);
  assert.equal(out.filter((n) => n.kind === "7d").length, 0);
  assert.equal(out.filter((n) => n.kind === "custom").length, 1);
  assert.equal(planMeta(out).autoOff, true);
});

test("fmtLocal 对空值给「无截止」", () => {
  assert.equal(fmtLocal(null), "无截止");
  assert.equal(fmtLocal(""), "无截止");
});

test.todo("fmtLocal 应当把非法时间兜成「无截止」，而不是 'Invalid Date'", () => {
  // 现象：fmtLocal("不是时间") 返回 "Invalid Date"。
  // 原因猜测：plan.mjs L99-108 只对假值兜底（if (!iso) return "无截止"），
  //   非空但解析不了的字符串会走到 new Date(iso).toLocaleString()，于是输出 Invalid Date。
  //   触发器：手工编辑过的 due_at、老数据里的奇怪时间串。
  assert.equal(fmtLocal("不是时间"), "无截止");
});

test("normalizeOffsets：脏输入清洗后仍然从远到近、区间内、去重", () => {
  const out = normalizeOffsets([30, 60, 60, -5, "abc", 99999, 1]);
  assert.deepEqual(out, [60, 30]);
});

test("snoozeTarget 对没有 due_at 的任务也能算出目标（不依赖 DDL 存在）", () => {
  const t = snoozeTarget({ due_at: null, remind_plan: [] }, 15, 0);
  assert.equal(t.atMs, 15 * 60e3);
  assert.equal(t.minutes, 15);
});

test("dndHits 对空输入返回空结果且不报错", () => {
  const r = dndHits([], { pings: {} }, 0, new Set());
  assert.deepEqual(r.hits, []);
  assert.equal(r.changed, false);
});
