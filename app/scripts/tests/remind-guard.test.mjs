import { test } from "node:test";
import assert from "node:assert/strict";
import {
  guardKey,
  bumpBudget,
  shouldStop,
  normalizeBudget,
  clearBudget,
  MAX_OPENS,
  MAX_RAPID,
  BUDGET_WINDOW_MS,
} from "../remind-guard.mjs";

const NOW = Date.parse("2026-12-03T10:00:00+08:00");

test("key 带 id + due + mode：换截止时间就是新一轮", () => {
  const a = guardKey({ id: "t1", dueAt: "2026-12-03T10:00:00Z", mode: "chase" });
  const b = guardKey({ id: "t1", dueAt: "2026-12-04T10:00:00Z", mode: "chase" });
  assert.notEqual(a, b);
});

test("快速闪退一次就停，不重开", () => {
  const b = bumpBudget(null, NOW, true);
  assert.equal(b.rapid, MAX_RAPID);
  assert.equal(shouldStop(b, NOW), true);
});

test("慢慢关（超过 2 秒）不算快速闪退，但总次数到 3 也停", () => {
  let b = null;
  for (let i = 0; i < MAX_OPENS; i++) b = bumpBudget(b, NOW + i * 5000, false);
  assert.equal(b.count, MAX_OPENS);
  assert.equal(b.rapid, 0);
  assert.equal(shouldStop(b, NOW + 30000), true);
});

test("一次慢关会把快速计数清零", () => {
  let b = bumpBudget(null, NOW, false);
  b = bumpBudget(b, NOW + 5000, false);
  assert.equal(b.rapid, 0);
  assert.equal(shouldStop(b, NOW + 10000), false);
});

test("超过 30 分钟预算重置", () => {
  const old = { count: 99, rapid: 99, firstAt: NOW, lastAt: NOW };
  const b = normalizeBudget(old, NOW + BUDGET_WINDOW_MS + 1);
  assert.equal(b.count, 0);
  assert.equal(b.rapid, 0);
});

test("clear 删掉一条，不影响其他", () => {
  const map = { a: { count: 2 }, b: { count: 1 } };
  clearBudget(map, "a");
  assert.equal("a" in map, false);
  assert.equal("b" in map, true);
});
