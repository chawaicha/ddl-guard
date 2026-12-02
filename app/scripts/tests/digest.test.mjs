/**
 * 每天 22:00 的「新增任务汇总」：items 里要能分辨出「AI 判成大任务」的那几条，
 * 汇总页靠 complex 字段挂红色「复杂」标签。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { makeSandbox } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(() => s.destroy());

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

/** 汇总的目标日：22:00 之前补昨天，22:00 之后算今天；都放在当天 12:00 */
function targetNoonIso() {
  const bj = new Date(Date.now() + 8 * 3600e3);
  if (bj.getUTCHours() < 22) bj.setUTCDate(bj.getUTCDate() - 1);
  bj.setUTCHours(12, 0, 0, 0);
  return new Date(bj.getTime() - 8 * 3600e3).toISOString();
}

test("digest：大任务带 complex=true，小动作不带", () => {
  const created = targetNoonIso();
  const due = new Date(Date.now() + 30 * 86400e3).toISOString();
  const shape = (value) => [{ kind: "shape", value, at: created, sent: true }];

  s.writeTasks([
    { id: "big1", title: "写课程论文", status: "pending", due_at: due, created_at: created, remind_plan: shape("big") },
    { id: "small1", title: "交报名表", status: "pending", due_at: due, created_at: created, remind_plan: shape("small") },
  ]);

  const r = s.run("tasks.mjs", ["digest", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const payload = JSON.parse(r.stdout);
  assert.equal(payload.length, 1);
  assert.equal(payload[0].type, "digest");

  const byId = new Map(payload[0].items.map((it) => [it.id, it]));
  assert.equal(byId.get("big1").complex, true, "大任务要标记成复杂");
  assert.equal(byId.get("small1").complex, false, "小动作不标");
});

test("digest：老数据没有形状节点时按规则兜底判断", () => {
  const created = targetNoonIso();
  const due = new Date(Date.now() + 30 * 86400e3).toISOString();

  s.writeTasks([
    { id: "old1", title: "写 3000 字课程论文并答辩", status: "pending", due_at: due, created_at: created, remind_plan: [] },
    { id: "old2", title: "去快递站取快递", status: "pending", due_at: due, created_at: created, remind_plan: [] },
  ]);

  const r = s.run("tasks.mjs", ["digest", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const byId = new Map(JSON.parse(r.stdout)[0].items.map((it) => [it.id, it]));
  assert.equal(byId.get("old1").complex, true, "写论文应被兜底判成大任务");
  assert.equal(byId.get("old2").complex, false, "取快递是小动作");
});
