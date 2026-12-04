import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRemindPlanV2,
  chaseAtMs,
  chaseDeadlineMs,
  chaseHit,
  chaseInfo,
  chaseMinutesOf,
  chaseText,
  DEFAULT_PLAN_CTX,
  habitPlan,
  nextOccurrence,
  nextRemindNode,
  parseRepeat,
  quietShift,
  rearmChase,
  repairFutureAuto,
  setChaseMinutes,
  suppressPlan,
  withManualNode,
  CHASE_KIND,
  KIND_H3,
  KIND_H6,
  KIND_TODAY,
  KIND_DAY0,
  KIND_D1,
  KIND_D3,
} from "../plan.mjs";

/** 北京时间 2026-11-19 08:00 */
const NOW = Date.parse("2026-11-19T00:00:00Z");
const min = (n) => n * 60e3;
const at = (iso) => Date.parse(iso);

const kinds = (plan) => plan.map((n) => n.kind);
const nodeOf = (plan, kind) => plan.find((n) => n.kind === kind);

test("自动提醒可以自定义档位：只排设置里的那一档", () => {
  const due = "2026-11-24T09:00:00Z";
  const plan = buildRemindPlanV2(due, NOW, {
    chaseMinutes: 60,
    autoTiers: [{ n: 2, u: "小时", at: "16:30" }],
  });
  assert.ok(nodeOf(plan, "h2"), "应该有一档 2 小时的节点");
  assert.ok(!nodeOf(plan, KIND_H6));
  assert.ok(!nodeOf(plan, KIND_H3));
});

test("一键关闭：只留追杀，不再排任何温和节点", () => {
  const due = "2026-11-24T09:00:00Z";
  const plan = buildRemindPlanV2(due, NOW, { chaseMinutes: 60, autoRemind: false });
  assert.deepEqual(kinds(plan), [CHASE_KIND]);
});

test("未来自动档不可能已经响过：sent 被修回 false，chase 不动", () => {
  const plan = [
    { kind: "h3", at: new Date(NOW + min(60)).toISOString(), sent: true },
    { kind: CHASE_KIND, at: new Date(NOW + min(30)).toISOString(), sent: true },
    { kind: "h6", at: new Date(NOW - min(10)).toISOString(), sent: true },
  ];
  const r = repairFutureAuto(plan, NOW);
  assert.equal(r.changed, true);
  assert.equal(r.plan[0].sent, false);
  assert.equal(r.plan[1].sent, true); // promise 的 chase 合法
  assert.equal(r.plan[2].sent, true); // 已经过去的节点不翻
});

test("剩余 5 天：3d / 1d / 6h / 3h / chase 都在，且都早于追杀", () => {
  const due = "2026-11-24T09:00:00Z"; // 北京 11-24 17:00
  const plan = buildRemindPlanV2(due, NOW);
  assert.deepEqual(kinds(plan).sort(), [KIND_DAY0, KIND_D1, KIND_D3, KIND_H3, KIND_H6, CHASE_KIND].sort());

  const chase = nodeOf(plan, CHASE_KIND);
  assert.equal(chase.minutes, 60);
  assert.equal(at(chase.at), at("2026-11-24T08:00:00Z")); // 16:00 北京

  for (const n of plan) {
    if (n.kind !== CHASE_KIND) assert.ok(at(n.at) < at(chase.at), `${n.kind} 应该在追杀之前`);
  }
});

test("静默顺延合并后，相对标签按实际剩余时间重算", () => {
  const now = Date.parse("2026-12-03T02:00:00Z"); // 北京 12-03 10:00
  const due = "2026-12-04T02:00:00Z"; // 北京 12-04 10:00
  const plan = buildRemindPlanV2(due, now, { chaseMinutes: 60, createdMs: now });
  const h6 = nodeOf(plan, KIND_H6);
  assert.equal(at(h6.at), at("2026-12-03T23:00:00Z")); // 04:00 -> 07:00
  assert.equal(h6.label, "3 小时后截止");
  assert.equal(nodeOf(plan, KIND_H3), undefined); // 同一分钟，合并
});

test("剩余 2 天：没有「提前三天」，但有一天的", () => {
  const due = "2026-11-21T09:00:00Z";
  const plan = buildRemindPlanV2(due, NOW);
  assert.ok(!nodeOf(plan, KIND_D3));
  assert.ok(nodeOf(plan, KIND_D1));
  assert.ok(nodeOf(plan, KIND_H6));
  assert.ok(nodeOf(plan, KIND_H3));
});

test("剩余 12 小时：没有「提前一天」，只有 6h / 3h / chase", () => {
  const due = "2026-11-19T12:00:00Z"; // 北京 20:00
  const plan = buildRemindPlanV2(due, NOW);
  assert.ok(!nodeOf(plan, KIND_D1));
  assert.ok(!nodeOf(plan, KIND_D3));
  assert.ok(nodeOf(plan, KIND_H6));
  assert.ok(nodeOf(plan, KIND_H3));
});

test("剩余 40 分钟：不给温和，只剩追杀（3 分钟后）", () => {
  const due = new Date(NOW + min(40)).toISOString();
  const plan = buildRemindPlanV2(due, NOW);
  assert.deepEqual(kinds(plan), [CHASE_KIND]);
  assert.equal(at(nodeOf(plan, CHASE_KIND).at), NOW + min(3));
});

test("剩余 2 小时：建完立刻温和，追杀仍在 DDL 前 1 小时", () => {
  const due = new Date(NOW + min(120)).toISOString();
  const plan = buildRemindPlanV2(due, NOW);
  const t = nodeOf(plan, KIND_TODAY);
  assert.ok(t);
  assert.equal(at(t.at), NOW + min(1));
  const c = nodeOf(plan, CHASE_KIND);
  assert.equal(at(c.at), Date.parse(due) - min(60));
});

// 「今天新增的任务」16:30 档已经拆掉：可见性交给每天 22:00 的汇总窗口
test("当天 16:30 不再生成节点，夜里也不会排温和", () => {
  const late = Date.parse("2026-11-19T10:00:00Z"); // 北京 18:00
  const due = "2026-11-22T09:00:00Z";
  const plan = buildRemindPlanV2(due, late);
  assert.ok(!nodeOf(plan, KIND_TODAY));
  for (const n of plan) {
    if (n.kind === CHASE_KIND) continue;
    const h = new Date(at(n.at) + 8 * 3600e3).getUTCHours();
    assert.ok(h >= 7 && h < 22, `${n.kind} 落在静默时段`);
  }
});

test("周期任务只有一条温和节点：强提醒已取消，传了也不认", () => {
  const plain = habitPlan("06:00", "daily", NOW);
  assert.equal(plain.length, 1);
  assert.ok(!plain.some((n) => n.kind === CHASE_KIND));

  // 老调用方可能还传 repeatChaseMinutes，现在必须被忽略
  const legacy = habitPlan("06:00", "daily", NOW, { repeatChaseMinutes: 30 });
  assert.equal(legacy.length, 1);
  assert.ok(!legacy.some((n) => n.kind === CHASE_KIND));
});

test("每周次数：weekly:2x3 = 周二 + 这周 3 次", () => {
  assert.deepEqual(parseRepeat("weekly:2x3"), { kind: "weekly", dow: 2, times: 3 });
  assert.equal(parseRepeat("weekly:2").times, 1);
  assert.equal(parseRepeat("weeklyx4").times, 4);
  assert.equal(parseRepeat("daily").times, 1);
  assert.equal(parseRepeat("weekly:2x99").times, 7); // 上限 7
});

test("每周没做满：下一次落在下一个提醒时刻，不等到下周二", () => {
  const now = Date.parse("2026-11-20T14:00:00Z"); // 北京 11-20 22:00（周五，21:30 已过）
  const plan = habitPlan("21:30", "weekly:5x3", now, {
    nextAt: nextOccurrence("21:30", "daily", now),
  });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].kind, "weekly");
  const bj = new Date(at(plan[0].at) + 8 * 3600e3);
  assert.equal(bj.getUTCDate(), 21); // 明天
  assert.equal(bj.getUTCHours(), 21);
  assert.equal(bj.getUTCMinutes(), 30);
});

test("22:00–07:00 的温和节点顺延到次日 07:00", () => {
  const p = quietShift(at("2026-11-19T15:00:00Z")); // 北京 23:00
  assert.equal(p, at("2026-11-19T23:00:00Z")); // 北京次日 07:00
  const early = quietShift(at("2026-11-19T20:00:00Z")); // 北京次日 04:00
  assert.equal(early, at("2026-11-19T23:00:00Z"));
});

test("追杀偏移读得到、也洗得干净", () => {
  assert.equal(chaseMinutesOf([{ kind: CHASE_KIND, minutes: 120 }]), 120);
  assert.equal(chaseMinutesOf([]), 60);
  assert.equal(chaseMinutesOf([{ kind: CHASE_KIND, minutes: 1 }]), 60); // 太小，回默认
  assert.equal(chaseMinutesOf([{ kind: CHASE_KIND, minutes: 99999 }]), 60); // 太大，回默认
  assert.equal(chaseText(60), "截止前 0 天 1 小时 0 分钟");
  assert.equal(chaseText(1500), "截止前 1 天 1 小时 0 分钟");
});

test("追杀时刻不早于现在 + 3 分钟", () => {
  const due = NOW + min(10);
  assert.equal(chaseAtMs(due, 60, NOW), NOW + min(3));
  assert.equal(chaseDeadlineMs({ due_at: new Date(due).toISOString(), remind_plan: [] }, NOW), NOW + min(3));
});

test("来不及提前 1 小时：追杀压到截止前 1 分钟，绝不越过 DDL", () => {
  // 16:00 截止、15:58 才建 —— 3 分钟的起弹缓冲会越过截止，必须压回来
  const due = NOW + min(2);
  assert.equal(chaseAtMs(due, 60, NOW), due - min(1));

  // 离截止只剩 20 秒：缓冲再退到 30 秒后，也不能超过截止
  const tight = NOW + 20e3;
  assert.equal(chaseAtMs(tight, 60, NOW), NOW + 30e3);
});

test("建完就快到的任务：追杀标签按实际剩余时间写", () => {
  const due = new Date(NOW + min(19)).toISOString();
  const c = nodeOf(buildRemindPlanV2(due, NOW), CHASE_KIND);
  assert.ok(c);
  assert.ok(at(c.at) < Date.parse(due), "追杀必须早于截止");
  assert.ok(!c.label.includes("1 小时"), `标签不该再写 1 小时：${c.label}`);
  assert.equal(c.minutes, 60, "用户设定的偏移仍然存 60，只是这次没空间");
});

test("追杀偏移设得比剩余时间还长：温和节点全部被丢弃", () => {
  const due = "2026-11-24T09:00:00Z";
  // 把追杀设成「截止前 5 天」，3d / 1d / 6h / 3h 全部晚于它
  const plan = buildRemindPlanV2(due, NOW, { chaseMinutes: 5 * 1440 });
  const chase = nodeOf(plan, CHASE_KIND);
  assert.ok(chase);
  for (const n of plan) {
    if (n.kind !== CHASE_KIND) assert.ok(at(n.at) < at(chase.at));
  }
  assert.ok(!nodeOf(plan, KIND_D3));
});

test("手填时刻：它之前和之后 20 分钟内的节点全部作废", () => {
  const due = "2026-11-21T09:00:00Z";
  const plan = buildRemindPlanV2(due, NOW);
  const T = "2026-11-19T10:00:00Z"; // 北京 18:00
  const after = suppressPlan(plan, T, "manual");
  const alive = after.filter((n) => !n.sent && n.kind !== CHASE_KIND);
  for (const n of alive) assert.ok(at(n.at) > at(T) + min(20), `${n.kind} 不该活着`);
  assert.equal(nodeOf(after, CHASE_KIND).sent, false); // 追杀不受影响
});

test("预设窗口左端是开区间：正好 T−15 的节点保留", () => {
  const plan = withManualNode([], new Date(NOW + min(10)).toISOString());
  const T = new Date(NOW + min(25)).toISOString(); // T−15 = +10
  const after = suppressPlan(plan, T, "preset");
  assert.equal(after[0].sent, false); // 正好等于左端，不进窗口
});

test("预设窗口右端是闭区间：正好 T+20 的节点作废", () => {
  const plan = withManualNode([], new Date(NOW + min(45)).toISOString());
  const T = new Date(NOW + min(25)).toISOString(); // T+20 = +45
  const after = suppressPlan(plan, T, "preset");
  assert.equal(after[0].sent, true);
});

test("already sent 的节点不会被抑制改写", () => {
  const plan = [{ kind: "snooze", at: new Date(NOW + min(5)).toISOString(), sent: true, label: "x" }];
  const after = suppressPlan(plan, new Date(NOW + min(30)).toISOString(), "manual");
  assert.equal(after[0].sent, true);
});

test("nextRemindNode 跳过已发节点和追杀节点", () => {
  const plan = buildRemindPlanV2("2026-11-21T09:00:00Z", NOW);
  const first = nextRemindNode(plan);
  assert.ok(first);
  assert.ok(first.kind !== CHASE_KIND);
  plan.forEach((n) => { n.sent = true; });
  assert.equal(nextRemindNode(plan), null);
});

test("chaseHit：到点才亮，已经答过或逾期太久都不亮", () => {
  const row = {
    due_at: "2026-11-24T09:00:00Z",
    remind_plan: [{ kind: CHASE_KIND, minutes: 60, at: "2026-11-24T08:00:00Z", sent: false }],
  };
  assert.equal(chaseHit(row, at("2026-11-24T07:59:00Z")), null);
  assert.ok(chaseHit(row, at("2026-11-24T08:00:00Z")));
  assert.equal(chaseHit({ ...row, remind_plan: [{ ...row.remind_plan[0], sent: true }] }, at("2026-11-24T08:05:00Z")), null);
  // 逾期 2 小时：不补
  assert.equal(chaseHit(row, at("2026-11-24T11:30:00Z")), null);
});

test("rearmChase：改了 DDL 后重新武装，时刻跟着走", () => {
  const old = [{ kind: CHASE_KIND, minutes: 90, at: "2026-11-20T08:00:00Z", sent: true, label: "x" }];
  const next = rearmChase(old, "2026-11-24T09:00:00Z", NOW);
  const chase = nodeOf(next, CHASE_KIND);
  assert.equal(chase.minutes, 90);
  assert.equal(chase.sent, false);
  assert.equal(at(chase.at), at("2026-11-24T07:30:00Z"));
});

test("setChaseMinutes：改偏移但保留已发状态", () => {
  const plan = [{ kind: CHASE_KIND, minutes: 60, at: "2026-11-24T08:00:00Z", sent: true, label: "x" }];
  const next = setChaseMinutes(plan, 180, "2026-11-24T09:00:00Z", NOW);
  const chase = nodeOf(next, CHASE_KIND);
  assert.equal(chase.minutes, 180);
  assert.equal(chase.sent, true);
  assert.equal(at(chase.at), at("2026-11-24T06:00:00Z"));
});

test("chaseInfo：跟随默认 / 单独设定 / 关掉", () => {
  assert.equal(chaseInfo([{ kind: CHASE_KIND, minutes: 60, at: "2026-11-24T08:00:00Z", sent: false }]).state, "default");
  const c = chaseInfo([{ kind: CHASE_KIND, minutes: 120, at: "2026-11-24T07:00:00Z", sent: false, custom: true }]);
  assert.equal(c.state, "custom");
  assert.equal(c.minutes, 120);
  const off = chaseInfo([{ kind: CHASE_KIND, minutes: 60, disabled: true, custom: true }]);
  assert.equal(off.state, "off");
  assert.equal(off.at, null);
});

test("buildRemindPlanV2：custom 跟着 ctx 标上；全局关掉时生成 disabled 节点", () => {
  const due = "2026-11-24T09:00:00Z";
  const a = buildRemindPlanV2(due, NOW, { ...DEFAULT_PLAN_CTX, chaseMinutes: 120, chaseCustom: true });
  assert.equal(nodeOf(a, CHASE_KIND).custom, true);
  assert.equal(nodeOf(a, CHASE_KIND).minutes, 120);
  const b = buildRemindPlanV2(due, NOW, { ...DEFAULT_PLAN_CTX, chaseDisabled: true });
  assert.equal(nodeOf(b, CHASE_KIND).disabled, true);
  assert.equal(nodeOf(b, CHASE_KIND).at, null);
  assert.equal(nodeOf(b, CHASE_KIND).sent, true);
});

test("setChaseMinutes：custom 能标能去，关掉时 at 为空", () => {
  const due = "2026-11-24T09:00:00Z";
  const base = buildRemindPlanV2(due, NOW, { ...DEFAULT_PLAN_CTX, chaseMinutes: 60 });
  const c1 = setChaseMinutes(base, 120, due, NOW, { custom: true });
  assert.equal(nodeOf(c1, CHASE_KIND).custom, true);
  assert.equal(nodeOf(c1, CHASE_KIND).minutes, 120);
  const c2 = setChaseMinutes(c1, 60, due, NOW, { custom: false });
  assert.equal(nodeOf(c2, CHASE_KIND).custom, undefined);
  assert.equal(nodeOf(c2, CHASE_KIND).minutes, 60);
  const c3 = setChaseMinutes(c2, 60, due, NOW, { custom: true, disabled: true });
  assert.equal(nodeOf(c3, CHASE_KIND).disabled, true);
  assert.equal(nodeOf(c3, CHASE_KIND).at, null);
});

test("setChaseMinutes：追杀提前到温和节点之前时，那条温和直接作废", () => {
  const due = "2026-11-24T09:00:00Z";
  const base = buildRemindPlanV2(due, NOW, { ...DEFAULT_PLAN_CTX, chaseMinutes: 60 });
  const soft = base.filter((n) => n.kind !== CHASE_KIND);
  assert.ok(soft.length > 0);
  const next = setChaseMinutes(base, 1440, due, NOW, { custom: true });
  const chaseAt2 = at(nodeOf(next, CHASE_KIND).at);
  for (const n of next) {
    if (n.kind === CHASE_KIND) continue;
    if (at(n.at) >= chaseAt2) assert.equal(n.sent, true, `${n.kind} 在追杀之后，应当作废`);
  }
});

test("chaseHit：disabled 的追杀节点永远不弹", () => {
  const row = {
    due_at: "2026-11-24T09:00:00Z",
    remind_plan: [{ kind: CHASE_KIND, minutes: 60, at: "2026-11-24T08:00:00Z", sent: false, disabled: true }],
  };
  assert.equal(chaseHit(row, at("2026-11-24T08:30:00Z")), null);
});
