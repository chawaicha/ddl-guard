/**
 * purge-overdue 的判据测试。
 *
 * 重点只有一件事：**只有「整件事都在欠账」的卡片会被删**。
 * 一个大任务里某一段过期了，它后面还有没到期的活，这张卡就不能被清掉，
 * 更不能被连带删除整棵树。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { makeSandbox } from "./helpers/sandbox.mjs";

const MIN = 60 * 1000;
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();

const leaf = (id, offsetMs, extra = {}) => ({
  id,
  title: id,
  status: "todo",
  due_at: offsetMs === null ? null : iso(offsetMs),
  created_at: iso(-6 * 60 * MIN),
  ...extra,
});

const child = (id, parentId, offsetMs, extra = {}) => ({
  ...leaf(id, offsetMs, extra),
  parent_id: parentId,
});

test("purge-overdue：叶子逾期删掉，没逾期的不动", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("late-leaf", -30 * MIN), // 过期 30 分钟 → 删
    leaf("on-time-leaf", 120 * MIN), // 两小时后 → 留
    leaf("no-due", null), // 没截止时间 → 留
  ]);

  const out = sb.run("tasks.mjs", ["purge-overdue"]);
  const j = JSON.parse(out.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.removed, 1);
  assert.deepEqual(
    sb.readTasks().map((r) => r.id).sort(),
    ["no-due", "on-time-leaf"]
  );
});

test("purge-overdue：大任务只有一段逾期时整棵树都保留", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("big", 20 * 60 * MIN), // 父自己的截止还有 20 小时
    child("big-a", "big", -9 * 60 * MIN), // 这一段逾期 9 小时
    child("big-b", "big", 60 * MIN), // 这一段还有 1 小时
  ]);

  const out = sb.run("tasks.mjs", ["purge-overdue"]);
  const j = JSON.parse(out.stdout);
  assert.equal(j.removed, 0, "不该删任何东西");
  assert.equal(sb.readTasks().length, 3, "整棵树都要在");
});

test("purge-overdue：父自己的截止过了 → 连子任务一起删", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("over-parent", -60 * MIN),
    child("kid-1", "over-parent", 60 * MIN),
    child("kid-2", "over-parent", 120 * MIN),
    leaf("keep", 240 * MIN),
  ]);

  const out = sb.run("tasks.mjs", ["purge-overdue"]);
  const j = JSON.parse(out.stdout);
  assert.equal(j.removed, 1, "只算父任务一张");
  assert.equal(j.withChildren, 3, "父 + 两个子");
  assert.deepEqual(sb.readTasks().map((r) => r.id), ["keep"]);
});

test("purge-overdue：所有子任务都过期 → 父任务也算逾期", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("all-late-parent", 30 * 60 * MIN), // 父自己还没到点
    child("k1", "all-late-parent", -120 * MIN),
    child("k2", "all-late-parent", -30 * MIN),
  ]);

  const out = sb.run("tasks.mjs", ["purge-overdue"]);
  const j = JSON.parse(out.stdout);
  assert.equal(j.removed, 1);
  assert.equal(sb.readTasks().length, 0);
});

test("purge-overdue：已完成的任务不参与（逾期也留着）", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("done-late", -60 * MIN, { status: "done" }),
    leaf("late", -60 * MIN),
  ]);

  sb.run("tasks.mjs", ["purge-overdue"]);
  assert.deepEqual(sb.readTasks().map((r) => r.id), ["done-late"]);
});

test("purge-overdue：已完成的子任务不计入「所有子任务都过期」", (t) => {
  const sb = makeSandbox();
  t.after(() => sb.destroy());

  sb.writeTasks([
    leaf("mix-parent", 30 * 60 * MIN),
    child("k-late", "mix-parent", -120 * MIN),
    child("k-done", "mix-parent", -60 * MIN, { status: "done" }),
    child("k-future", "mix-parent", 120 * MIN),
  ]);

  sb.run("tasks.mjs", ["purge-overdue"]);
  assert.equal(sb.readTasks().length, 4, "还有未来的一段没做，整棵树要留着");
});
