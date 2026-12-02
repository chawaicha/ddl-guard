/**
 * due --json 的契约测试。
 *
 * 为什么值得单测这一层：due 的输出是 alarm.mjs 唯一的输入口，字段名一改，
 * 弹窗就静默失效（不报错、只是不弹）。所以这里把字段**集合**钉死：
 * 以后加字段必须显式改这条断言，不能悄悄漏出去。
 *
 * 时钟全部钉死：所有 due 调用都带 --now "2026-11-18 10:00"（北京时间）。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSandbox } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(() => s.destroy());

// 北京时间 10:00 == 02:00Z。所有断言都围绕这个时刻。
const NOW = "2026-11-18 10:00";
const NOW_MS = Date.parse("2026-11-18T02:00:00.000Z");
const HOUR = 3600e3;

/** 清空沙箱数据目录，保证每条测试互不影响 */
function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

/** 一条「节点已到点、任务还没到期」的标准任务 */
function task(over = {}) {
  return {
    id: "t1",
    title: "写论文提纲",
    action: null,
    due_at: "2026-11-18T12:00:00.000Z", // 北京 20:00，还在未来
    due_text: null,
    remind_plan: [{ kind: "custom", at: "2026-11-18T01:00:00.000Z", label: "提醒我", sent: false }],
    confidence: 0.9,
    source_text: "通知原文",
    source_hash: "hash-t1",
    source_app: null,
    source_window: null,
    status: "pending",
    snooze_count: 0,
    ...over,
  };
}

const due = (args = []) => s.run("tasks.mjs", ["due", "--json", "--now", NOW, ...args]);

/* ------------------------------------------------------------------ */

test("空库：stdout 就是 []，--out 文件内容也是 []", () => {
  const r = due();
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "[]", "空库时 stdout 必须是可解析的空数组");

  const out = join(s.root, "q.json");
  const r2 = due(["--out", out]);
  assert.equal(r2.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), [], "--out 文件内容必须是 []");
});

test("命中：字段集合精确等于 12 个，多一个少一个都失败", () => {
  s.writeTasks([task()]);
  const r = due();
  assert.equal(r.code, 0);
  const payload = s.json(r);
  assert.equal(payload.length, 1, "应当命中 1 条");

  const row = payload[0];
  // 用排序比较 = 断言「集合」而不是「顺序」，插入顺序变化不该让测试变红
  assert.deepEqual(
    Object.keys(row).sort(),
    ["action", "chase_at", "chase_text", "due_at", "final", "group_at", "group_id", "group_items", "id", "label", "label_kind", "missed", "mode", "next_at", "parent_title", "title"],
    "due --json 的字段表是 alarm 的契约，改动必须显式更新这条断言"
  );
  assert.equal(row.id, "t1");
  assert.equal(row.title, "写论文提纲");
  assert.equal(row.label, "提醒我");
  assert.equal(row.label_kind, "custom");
  assert.equal(row.final, false);
  assert.equal(row.mode, "soft");
  assert.equal(row.parent_title, null);
});

test("子任务命中：title 带「大任务·小任务」，parent_title 是父任务名", () => {
  s.writeTasks([
    task({ id: "p1", title: "课程设计", remind_plan: [] }),
    task({
      id: "k1",
      title: "画流程图",
      parent_id: "p1",
      remind_plan: [{ kind: "1h", at: "2026-11-18T01:30:00.000Z", label: "1 小时后截止", sent: false }],
    }),
  ]);
  const payload = s.json(due());
  assert.equal(payload.length, 1);
  assert.equal(payload[0].title, "课程设计·画流程图");
  assert.equal(payload[0].parent_title, "课程设计");
});

test("--dry：一个字节都不写（tasks.jsonl 哈希不变、不生成 showing.json）", () => {
  s.writeTasks([task()]);
  const before = s.hashData();

  const r = s.run("tasks.mjs", ["due", "--json", "--dry", "--now", NOW]);
  assert.equal(r.code, 0);
  assert.equal(s.json(r).length, 1, "dry 也要能看到命中内容");
  assert.equal(s.hashData(), before, "--dry 不许改 data 目录任何字节");
  assert.equal(s.exists("showing.json"), false, "due 本来就不该写 showing.json");
});

test("--out 指向不可写路径：不许抛未捕获异常，必须有可读错误", () => {
  s.writeTasks([task()]);
  const bad = join(s.root, "definitely-not-a-dir", "sub", "q.json");
  const r = due(["--out", bad]);

  assert.equal(r.error, null, "不该出现 spawn 级别的异常");
  assert.ok(
    r.code === 0 || r.code === 1,
    `可读错误或非零退出码都行，实际 code=${r.code}`
  );
  // 命中路径上的写失败会走 console.error("写队列文件失败：...")
  assert.match(r.stderr, /写队列文件失败|ENOENT|no such file/i, "必须给出可读的错误信息");
  assert.doesNotMatch(r.stderr, /at\s+\S+\.mjs:\d+/, "不许把调用栈喷给用户");
});

test("锁：已有一把新鲜锁时本轮直接跳过（输出 []，不处理）", () => {
  s.writeTasks([task()]);
  // 手工放一把刚写出来的锁，模拟「另一个进程正在巡检」
  writeFileSync(join(s.data, "due.lock"), String(process.pid), "utf8");

  const r = due();
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "[]", "抢不到锁就该输出空数组");
  assert.equal(s.exists("due.lock"), true, "锁是别人的，不许顺手删掉");
});

test("陈旧锁：mtime 超过 4 分钟的锁会被清掉，本轮正常执行", () => {
  s.writeTasks([task()]);
  const lock = join(s.data, "due.lock");
  writeFileSync(lock, "99999", "utf8");
  const old = new Date(Date.now() - 4 * 60e3);
  utimesSync(lock, old, old);

  const r = due();
  assert.equal(r.code, 0);
  assert.equal(s.json(r).length, 1, "陈旧锁不该挡住巡检");
  assert.equal(s.exists("due.lock"), false, "用完必须把锁清掉");
});

test("showing 去重：屏幕上有这只蟑螂就不重复弹；21 分钟后又能命中", () => {
  s.writeTasks([task()]);

  // 登记时间贴着 --now，视为「还在屏幕上」
  s.writeJson("showing.json", [{ id: "t1", at: NOW_MS }]);
  assert.equal(s.json(due()).length, 0, "已在屏幕上，不该再弹");

  // 推到 21 分钟前 —— 超过 SHOWING_STALE_MS(20 分钟)，视为过期
  s.writeJson("showing.json", [{ id: "t1", at: NOW_MS - 21 * 60e3 }]);
  assert.equal(s.json(due()).length, 1, "登记过期后应当重新命中");
});

test("已标记 sent 的节点不再命中", () => {
  s.writeTasks([
    task({ remind_plan: [{ kind: "custom", at: "2026-11-18T01:00:00.000Z", label: "提醒我", sent: true }] }),
  ]);
  assert.deepEqual(s.json(due()), []);
});

test("promise 哨兵不算提醒节点（承诺静默期不能弹）", () => {
  s.writeTasks([
    task({
      remind_plan: [
        { kind: "promise", at: "2026-11-18T01:00:00.000Z", label: "已承诺，提醒暂停", sent: true },
        { kind: "muted", at: "9999-12-31T00:00:00.000Z", sent: true },
      ],
    }),
  ]);
  assert.deepEqual(s.json(due()), [], "承诺期只剩最后一条 final 才能弹");
});

test("--now 真的能钉住时钟：节点比现在晚 20 分钟就不该命中", () => {
  s.writeTasks([
    task({ remind_plan: [{ kind: "custom", at: new Date(NOW_MS + 20 * 60e3).toISOString(), label: "稍后", sent: false }] }),
  ]);
  assert.deepEqual(s.json(due()), [], "未到点的节点不许提前弹");
});

/* ================= 专注模式 与「最后一小时」 ================= */

/** 只剩一条 final 节点的任务；at 卡在 NOW 之前 = 「该弹了」 */
const finalTask = (over = {}) =>
  task({
    remind_plan: [{ kind: "final", at: new Date(NOW_MS - 60e3).toISOString(), label: "最后一小时", sent: false }],
    ...over,
  });

/** 打开专注模式（until 是毫秒时间戳） */
const setDnd = (minutes = 60) =>
  s.writeJson("dnd.json", { until: NOW_MS + minutes * 60e3, minutes, set_at: NOW_MS, pings: {} });

test("专注模式：连「最后一小时」也不弹（逾期任务）", () => {
  // 回归：曾经 final 无条件穿透勿扰，导致用户点了专注仍被「已逾期 2 小时」打断
  setDnd(60);
  s.writeTasks([finalTask({ due_at: new Date(NOW_MS - 2 * HOUR).toISOString() })]);
  assert.deepEqual(s.json(due()), [], "专注期间 final 不再穿透");
});

test("专注模式：未逾期的 final 也压住（距截止 90 分钟，不在 40/5 窗口）", () => {
  setDnd(60);
  s.writeTasks([finalTask({ due_at: new Date(NOW_MS + 90 * 60e3).toISOString() })]);
  assert.deepEqual(s.json(due()), []);
});

test("非专注：逾期任务的 final 弹一次就收手，不再重挂", () => {
  // 回归：曾经每 10 分钟重挂一次，逾期两小时还在催
  s.writeTasks([finalTask({ due_at: new Date(NOW_MS - 2 * HOUR).toISOString() })]);

  const first = s.run("tasks.mjs", ["due", "--json", "--now", NOW]);
  assert.equal(s.json(first).length, 1, "逾期任务仍会最后弹一次，不能完全哑掉");

  const row = s.readTasks()[0];
  const finals = row.remind_plan.filter((n) => n.kind === "final");
  assert.equal(finals.length, 1, "不许再生出新的 final");
  assert.equal(finals[0].sent, true, "唯一的那条必须标成已发");
});
