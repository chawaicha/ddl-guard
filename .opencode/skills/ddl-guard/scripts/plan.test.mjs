/**
 * plan.mjs 的单元测试 —— 提醒时刻计算的安全网。
 *
 * 跑：node --test .opencode/skills/ddl-guard/scripts/
 *
 * 这些用例纯靠造数据，不碰数据库、不碰文件。以前要验证「逾期 12 天该不该响」
 * 得真去建一条任务、等它逾期、再看弹不弹，跑完还可能污染库 —— 所以干脆不测。
 * 现在改完规则跑一下，绿了就放心。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildRemindPlan,
  rebuildPlan,
  silentPlan,
  withNextFinal,
  snoozeTarget,
  dndHits,
  isPromised,
  isReminder,
  planMeta,
  planCtx,
  nearNodeOf,
  normalizeOffsets,
  parseUserTime,
  guessShape,
  tooOld,
  DEFAULT_PLAN_CTX,
  MUTED_KIND,
  PROMISE_KIND,
  FINAL_KIND,
  buildRemindPlanV2,
  KIND_DAY0,
  suppressPlan,
} from "./plan.mjs";

const iso = (ms) => new Date(ms).toISOString();
const kinds = (plan) => plan.map((n) => n.kind);
const H = 3600e3;
const D = 86400e3;

// 北京时间 10:00（= 02:00Z）。这个点钟在 16:30 之前，方便构造「远期档还没到」
const NOW = Date.UTC(2026, 10, 18, 2, 0, 0);
// 北京时间 17:00（= 09:00Z）。这个点钟刚过 16:30 半小时，用来构造「刚错过」
const NOW_LATE = Date.UTC(2026, 10, 18, 9, 0, 0);

/* ================= 场景 1：正常任务，远期 3 档 + 临期 2 档 ================= */
test("七天后截止：远期三档 + 临期两档（出厂默认 1h / 30min）", () => {
  const due = Date.UTC(2026, 10, 25, 14, 0, 0); // 北京 11/25 22:00
  const plan = buildRemindPlan(iso(due), NOW);
  assert.deepEqual(kinds(plan), ["7d", "3d", "1d", "1h", "30m"]);
  // 远期档统一落在当天 16:30（北京），也就是 08:30Z
  assert.equal(plan[0].at, iso(Date.UTC(2026, 10, 18, 8, 30, 0)));
  assert.equal(plan[3].at, iso(due - H)); // 临期档跟着 DDL 倒排
  assert.equal(plan[4].at, iso(due - 30 * 60e3));
  assert.ok(plan.every((n) => n.sent === false));
});

/* ================= 场景 2：逾期 12 天 —— 完全静音 ================= */
test("逾期 12 天：一个提醒都不排（历史通知，不该半夜跳出来吓人）", () => {
  const plan = buildRemindPlan(iso(NOW - 12 * D), NOW);
  assert.deepEqual(plan, []);
});

test("逾期 12 天：也过不了 tooOld 那道护栏", () => {
  assert.equal(tooOld(iso(NOW - 12 * D), NOW), true);
  assert.equal(tooOld(iso(NOW + 1 * D), NOW), false);
  assert.equal(tooOld(null, NOW), false);
});

/* ================= 场景 3：逾期 2 小时 —— 合并成一条，不逐条弹 ================= */
test("逾期 2 小时：合并成 1 条补发，而不是把错过的档位逐个弹一遍", () => {
  const plan = buildRemindPlan(iso(NOW - 2 * H), NOW);
  assert.deepEqual(kinds(plan), ["late"]);
  // 补发时刻 = 现在 + 5 分钟（别立刻砸脸上）
  assert.equal(plan[0].at, iso(NOW + 5 * 60e3));
});

test("逾期超过宽限期（6h）：不再补发", () => {
  assert.deepEqual(buildRemindPlan(iso(NOW - 7 * H), NOW), []);
});

/* ================= 场景 4：只剩 20 分钟 —— 立刻提醒，别静默到期 ================= */
test("只剩 20 分钟：两个临期档都过了，那就 1 分钟后立刻提醒一次", () => {
  const plan = buildRemindPlan(iso(NOW + 20 * 60e3), NOW);
  assert.deepEqual(kinds(plan), ["now"]);
  assert.equal(plan[0].at, iso(NOW + 60e3));
  assert.match(plan[0].label, /不到 30 分钟就截止/);
});

test("剩 45 分钟：只排得上半小时那档，1 小时那档已经过了", () => {
  const plan = buildRemindPlan(iso(NOW + 45 * 60e3), NOW);
  assert.deepEqual(kinds(plan), ["30m"]);
});

test("刚刚错过远期档（16:30 过了半小时）：补一刀", () => {
  const due = Date.UTC(2026, 10, 25, 14, 0, 0);
  const plan = buildRemindPlan(iso(due), NOW_LATE);
  // late 补在「现在 + 5 分钟」，比其它档都早，所以排在最前面
  assert.deepEqual(kinds(plan), ["late", "3d", "1d", "1h", "30m"]);
});

/* ================= 场景 5：用户改了提醒节奏，临期档跟着变 ================= */
test("用户在设置里改成 3h/1h/30min：临期档跟着变，远期档不动", () => {
  const ctx = planCtx({ nearNodes: [180, 60, 30].map(nearNodeOf) });
  const due = Date.UTC(2026, 10, 25, 14, 0, 0);
  const plan = buildRemindPlan(iso(due), NOW, ctx);
  assert.deepEqual(kinds(plan), ["7d", "3d", "1d", "3h", "1h", "30m"]);
});

test("节点清洗：太近/太远/重复的都挡掉，从远到近排，最多 8 个", () => {
  assert.deepEqual(normalizeOffsets([60, 30]), [60, 30]);
  assert.deepEqual(normalizeOffsets([30, 60, 60, 1, 99999]), [60, 30]);
  assert.equal(normalizeOffsets([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]).length, 8);
  assert.deepEqual(normalizeOffsets(["abc", null, 60]), [60]);
  assert.equal(nearNodeOf(180).kind, "3h");
  assert.equal(nearNodeOf(45).kind, "45m");
  assert.equal(nearNodeOf(1440).kind, "1d");
});

/* ================= 场景 6：点了「现在就去做」之后 final 有没有重新挂上 ================= */
test("点过「现在就去做」：final 重新挂上，且只留一条、时间往后推 10 分钟", () => {
  const stale = [
    { kind: FINAL_KIND, at: iso(NOW - H), label: "最后一小时", sent: true },
    { kind: PROMISE_KIND, at: iso(NOW - 2 * H), label: "已承诺，静默", sent: true },
  ];
  const after = withNextFinal(stale, NOW);
  const finals = after.filter((n) => n.kind === FINAL_KIND);
  assert.equal(finals.length, 1, "旧的那条 final 要被换掉，不能越攒越多");
  assert.equal(finals[0].at, iso(NOW + 10 * 60e3));
  assert.equal(finals[0].sent, false);
  // 承诺哨兵必须原样留着，否则静默期就白点了
  assert.ok(after.some((n) => n.kind === PROMISE_KIND));
  assert.equal(isPromised(after), true);
});

test("承诺哨兵不算提醒节点（数条数、挑下一次的时候要跳过）", () => {
  const plan = [
    { kind: PROMISE_KIND, at: iso(NOW), sent: true },
    { kind: FINAL_KIND, at: iso(NOW + 10 * 60e3), sent: false },
    { kind: MUTED_KIND, at: "9999-12-31T00:00:00.000Z", sent: true },
  ];
  assert.equal(plan.filter(isReminder).length, 1);
});

/* ================= 场景 7：勿扰时段里哪些放行、哪些必须压住 ================= */
test("勿扰兜底：只放行 40 分钟圈内的，逾期的 / 已承诺的 / 已弹过的都压住", () => {
  const rows = [
    { id: "a", due_at: iso(NOW + 30 * 60e3), remind_plan: [] }, // 放行
    { id: "b", due_at: iso(NOW + 3 * 60e3), remind_plan: [] }, // 放行（更强的那档）
    { id: "c", due_at: iso(NOW + 90 * 60e3), remind_plan: [] }, // 太远，压住
    { id: "d", due_at: iso(NOW - 60 * 60e3), remind_plan: [] }, // 已逾期，压住
    { id: "e", due_at: iso(NOW + 10 * 60e3), remind_plan: [{ kind: PROMISE_KIND, sent: true }] }, // 已承诺，压住
  ];
  const r = dndHits(rows, { pings: {} }, NOW, new Set());
  assert.deepEqual(
    r.hits.map((h) => h.task.id),
    ["a", "b"]
  );
  assert.match(r.hits[0].dueNodes[0].label, /距截止 30 分钟/);
  assert.equal(r.hits[1].dueNodes[0].label, "距截止不到 5 分钟");
  assert.equal(r.changed, true);
  // 伪节点不能写回 remind_plan
  assert.equal(r.hits[0].dueNodes[0].kind, "dnd");
});

test("勿扰兜底不会重复弹同一档", () => {
  const rows = [{ id: "a", due_at: iso(NOW + 30 * 60e3), remind_plan: [] }];
  const first = dndHits(rows, { pings: {} }, NOW, new Set());
  assert.equal(first.hits.length, 1);
  const second = dndHits(rows, { pings: first.pings }, NOW, new Set());
  assert.equal(second.hits.length, 0);
  assert.equal(second.changed, false);
});

test("勿扰兜底：已经在弹窗里的不再重复放行", () => {
  const rows = [{ id: "a", due_at: iso(NOW + 30 * 60e3), remind_plan: [] }];
  const r = dndHits(rows, { pings: {} }, NOW, new Set(["a"]));
  assert.equal(r.hits.length, 0);
});

test("勿扰兜底：最后 5 分钟那条会顺带把 40 分钟那条标掉，不补第二遍", () => {
  const rows = [{ id: "a", due_at: iso(NOW + 3 * 60e3), remind_plan: [] }];
  const first = dndHits(rows, { pings: {} }, NOW, new Set());
  assert.equal(first.pings.a.m5, true);
  assert.equal(first.pings.a.m40, true);
  const second = dndHits(rows, { pings: first.pings }, NOW, new Set());
  assert.equal(second.hits.length, 0);
});

/* ================= 连带：延后不越界 ================= */
test("延后 15 分钟：不会越过下一个客观提醒节点", () => {
  const row = {
    due_at: iso(NOW + 5 * H),
    remind_plan: [{ kind: "1h", at: iso(NOW + 10 * 60e3), sent: false }],
  };
  const t = snoozeTarget(row, 15, NOW);
  assert.equal(t.atMs, NOW + 10 * 60e3);
  assert.equal(t.minutes, 10);
});

test("延后 15 分钟：不会越过 DDL 本身", () => {
  const row = { due_at: iso(NOW + 5 * 60e3), remind_plan: [] };
  assert.equal(snoozeTarget(row, 15, NOW).atMs, NOW + 5 * 60e3);
});

test("延后 15 分钟：至少要往后挪 1 分钟，否则弹窗原地打转", () => {
  const row = { due_at: iso(NOW + 5 * H), remind_plan: [] };
  assert.equal(snoozeTarget(row, 15, NOW).minutes, 15);
  const tight = { due_at: iso(NOW + 5 * H), remind_plan: [{ kind: "x", at: iso(NOW + 10e3), sent: false }] };
  assert.equal(snoozeTarget(tight, 15, NOW).minutes, 1);
});

/* ================= 连带：重建计划时不许吞掉用户自己的设置 ================= */
test("重建计划：自动档重排，自己加的提醒和监督哨兵都留着", () => {
  const row = {
    due_at: iso(NOW + 7 * D + 12 * H),
    remind_plan: [
      { kind: "custom", at: iso(NOW + 6 * D), label: "交前再看一眼", sent: false },
      { kind: "supervise", at: "0001-01-01T00:00:00.000Z", token: "abc", sent: true },
      { kind: "1h", at: iso(NOW + D), label: "旧的", sent: false },
    ],
  };
  const plan = rebuildPlan(row, NOW);
  assert.equal(plan.filter((n) => n.kind === "custom").length, 1);
  assert.equal(plan.filter((n) => n.kind === "supervise").length, 1);
  assert.equal(planMeta(plan).custom[0].label, "交前再看一眼");
  assert.ok(plan.some((n) => n.kind === "7d"), "自动档要重新排出来");
});

test("重建计划：用户关了自动提醒（muted 哨兵）就不能再排自动档", () => {
  const row = {
    due_at: iso(NOW + 7 * D),
    remind_plan: [{ kind: MUTED_KIND, at: "9999-12-31T00:00:00.000Z", sent: true }],
  };
  const plan = rebuildPlan(row, NOW);
  assert.equal(plan.filter(isReminder).length, 0);
  assert.equal(planMeta(plan).autoOff, true);
});

test("拆过的大任务：自动档换成「已关」哨兵，亲手设的留着", () => {
  const plan = silentPlan([
    { kind: "7d", at: iso(NOW + D), sent: false },
    { kind: "custom", at: iso(NOW + D), label: "我加的", sent: false },
  ]);
  assert.equal(plan.filter((n) => n.kind === "7d").length, 0);
  assert.equal(plan.filter((n) => n.kind === "custom").length, 1);
  assert.ok(plan.some((n) => n.kind === MUTED_KIND));
});

/* ================= 连带：时间解析与类型猜测 ================= */
test("面板传来的时间按北京时间补 +08:00", () => {
  assert.equal(parseUserTime("2026-11-25T22:00"), "2026-11-25T14:00:00.000Z");
  assert.equal(parseUserTime("2026-11-25 22:00"), "2026-11-25T14:00:00.000Z");
  assert.throws(() => parseUserTime(""));
  assert.throws(() => parseUserTime("下周三"));
});

test("大小任务的判断：拿不准往「小动作」偏", () => {
  assert.equal(guessShape({ title: "写论文" }, NOW), "big");
  assert.equal(guessShape({ title: "交个截图" }, NOW), "small");
  // 弱信号 + 时间还宽裕，才敢判大
  assert.equal(guessShape({ title: "整理笔记", dueAt: iso(NOW + 5 * D) }, NOW), "big");
  assert.equal(guessShape({ title: "整理笔记", dueAt: iso(NOW + 3 * H) }, NOW), "small");
});

test("默认策略自洽：出厂就是 1 小时 / 半小时", () => {
  assert.deepEqual(
    DEFAULT_PLAN_CTX.nearNodes.map((n) => n.minutes),
    [60, 30]
  );
  assert.deepEqual(DEFAULT_PLAN_CTX.dndPingMinutes, [40, 5]);
  // 传了残缺的 ctx 也要能跑（缺什么补什么）
  const ctx = planCtx({ nearNodes: [] });
  assert.equal(ctx.nearNodes.length, 2);
});

/* ================= v2 分档（2026-11-24 用户规格） =================
 * ≤1h 只有追杀；1–3h 立刻温和一次；3–24h 6h/3h；
 * 24h–3 天 + 前一天 16:30；>3 天 + 提前三天；所有任务都有创建当天 16:30。
 */
const v2 = (dueIso, now, extra = {}) =>
  buildRemindPlanV2(dueIso, now, { ...DEFAULT_PLAN_CTX, ...extra });
const v2kinds = (plan) => plan.map((n) => n.kind);

test("v2：剩余 ≤1 小时只有追杀，不给温和", () => {
  const plan = v2(iso(NOW + 40 * 60e3), NOW);
  assert.deepEqual(v2kinds(plan), ["chase"]);
});

test("v2：1–3 小时建的时候立刻温和一次，6h/3h 已过点不再排", () => {
  const plan = v2(iso(NOW + 2 * H), NOW);
  assert.deepEqual(v2kinds(plan), ["today", "chase"]);
  assert.equal(plan[0].at, iso(NOW + 60e3));
  // 创建当天 16:30 晚于追杀（due−60min = 11:00），被丢掉
  assert.ok(!plan.some((n) => n.kind === KIND_DAY0));
});

test("v2：3–24 小时排 6h、3h，再加创建当天 16:30", () => {
  const plan = v2(iso(NOW + 10 * H), NOW);
  assert.deepEqual(v2kinds(plan), ["h6", KIND_DAY0, "h3", "chase"]);
  assert.equal(plan[1].at, iso(Date.UTC(2026, 10, 18, 8, 30, 0))); // 北京 16:30
});

test("v2：24 小时–3 天加「提前一天 16:30」", () => {
  const plan = v2(iso(NOW + 40 * H), NOW);
  assert.ok(v2kinds(plan).includes("d1"));
  assert.equal(
    plan.find((n) => n.kind === "d1").at,
    iso(Date.UTC(2026, 10, 19, 8, 30, 0)) // 11/19 北京 16:30
  );
  assert.ok(!v2kinds(plan).includes("d3"));
});

test("v2：超过 3 天再加「提前三天」", () => {
  const plan = v2(iso(NOW + 5 * D), NOW);
  assert.ok(v2kinds(plan).includes("d3"));
  assert.ok(v2kinds(plan).includes("d1"));
});

test("v2：创建时已过 16:30，创建当天节点立刻提醒", () => {
  const plan = v2(iso(NOW_LATE + 10 * H), NOW_LATE);
  const day0 = plan.find((n) => n.kind === KIND_DAY0);
  assert.ok(day0, "应该有创建当天节点");
  assert.equal(day0.at, iso(NOW_LATE + 60e3));
});

test("v2：创建当天 16:30 晚于追杀时不出现", () => {
  // 北京 10:00 建，当天 15:00 截止：追杀 14:00，16:30 的节点没意义
  const plan = v2(iso(Date.UTC(2026, 10, 18, 7, 0, 0)), NOW);
  assert.ok(!plan.some((n) => n.kind === KIND_DAY0));
});

test("v2：所有温和节点严格早于追杀", () => {
  for (const h of [2, 10, 40, 24 * 5]) {
    const plan = v2(iso(NOW + h * H), NOW);
    const chaseAt = plan.find((n) => n.kind === "chase").at;
    for (const n of plan.filter((x) => x.kind !== "chase")) {
      assert.ok(n.at < chaseAt, `${n.kind} 应早于追杀`);
    }
  }
});

test("v2：15 分钟预设的抑制窗是 (T−15, T+20]，手动是 T 之前全部 + T 后 20 分钟", () => {
  const T = NOW + 30 * 60e3;
  const plan = [
    { kind: "h6", at: iso(T - 60 * 60e3), sent: false },
    { kind: "h3", at: iso(T - 10 * 60e3), sent: false },
    { kind: "d1", at: iso(T + 10 * 60e3), sent: false },
    { kind: "chase", at: iso(T + 60 * 60e3), sent: false },
  ];
  const preset = suppressPlan(plan, T, "preset");
  assert.equal(preset[0].sent, false, "T−60min 不在窗内");
  assert.equal(preset[1].sent, true, "T−10min 在窗内");
  assert.equal(preset[2].sent, true, "T+10min 在窗内");
  assert.equal(preset[3].sent, false, "追杀永不被抑制");

  const manual = suppressPlan(plan, T, "manual");
  assert.equal(manual[0].sent, true, "手动：T 之前全部作废");
  assert.equal(manual[3].sent, false);
});
