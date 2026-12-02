/**
 * remind.mjs 的弹窗状态机（HTTP 级，绝不弹窗、绝不联网）。
 *
 * 起法：remind.mjs --queue <沙箱队列> --port 0 --no-open
 *   --port 0 让系统分配随机端口，进程把地址打在 stdout 的「地址 http://127.0.0.1:<port>」
 *   那一行；--no-open 保证它不去 spawn Edge。
 *
 * 为什么不用 --demo：demo 会让 doAction 直接空转（remind.mjs L276），
 * 锁定 / 门禁 / 重放这些行为就被掩盖了。测试要的是真实状态机，
 * 沙箱已经保证写库只落在临时目录，所以放心用真实分支。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSandbox, waitFor } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(async () => {
  // 给被 kill 的子进程一点时间释放文件句柄，否则 Windows 上 rm 可能 EBUSY
  await new Promise((r) => setTimeout(r, 300));
  s.destroy();
});

const LOCK_BEFORE_MINUTES = 30; // remind.mjs L125
const MAX_SNOOZE = 2; // remind.mjs L123

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

const inMin = (m) => new Date(Date.now() + m * 60e3).toISOString();

/** 队列项：remind 直接读它，不查库 */
const Q = (id, over = {}) => ({
  id,
  title: "任务-" + id,
  action: null,
  due_at: inMin(180),
  snooze_count: 0,
  ...over,
});

/** 库里对应的任务：任务的「收工轮询」每 10 秒查一次 status，必须存在且是 pending */
const T = (id, over = {}) => ({
  id,
  title: "任务-" + id,
  action: null,
  due_at: inMin(180),
  remind_plan: [],
  confidence: 0.8,
  source_text: "x",
  source_hash: "hash-" + id,
  status: "pending",
  snooze_count: 0,
  ...over,
});

const getJson = async (base, path) => {
  const res = await fetch(base + path);
  return res.json();
};
const postJson = async (base, path, body) => {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
};

/**
 * 从题目文本里自己把答案算出来。
 * 服务端**不把答案下发给客户端**（这是对的：判题必须在服务端），
 * 所以测试只能像人一样读题、自己算。题面格式见 remind.mjs makeQuestion：`a op b = ?`。
 */
function solve(text) {
  const m = String(text).match(/(\d+)\s*([+\-×÷])\s*(\d+)/);
  assert.ok(m, `看不懂这道题：${JSON.stringify(text)}`);
  const a = Number(m[1]);
  const op = m[2];
  const b = Number(m[3]);
  if (op === "+") return a + b;
  if (op === "-") return a - b;
  if (op === "×") return a * b;
  return a / b; // ÷（出题保证整除）
}

/** 起一个 remind 进程，跑完 fn 后关掉 */
async function withServer(queue, tasks, fn, extraArgs = []) {
  if (tasks) s.writeTasks(tasks);
  // 注意：--queue 要的是「一个 JSON 数组」文件（alarm.mjs 用 tasks.mjs due --out 生成的那种），
  // 不是剪贴板队列的 queue.jsonl（那是逐行 JSON）。
  const qPath = join(s.root, "remind-queue.json");
  writeFileSync(qPath, JSON.stringify(queue, null, 2), "utf8");

  const bg = s.spawnBg("remind.mjs", ["--queue", qPath, "--port", "0", "--no-open", ...extraArgs]);
  let port;
  try {
    port = await waitFor(() => {
      const m = bg.stdout.match(/127\.0\.0\.1:(\d+)/);
      return m ? Number(m[1]) : false;
    }, 20000);
  } catch (e) {
    bg.kill();
    throw new Error(`remind 没起来：${e.message}\nstdout=${bg.stdout}\nstderr=${bg.stderr}`);
  }

  try {
    return await fn({ base: `http://127.0.0.1:${port}`, port, bg });
  } finally {
    bg.kill();
  }
}

/* ================= /state ================= */

test("GET /state：字段齐全，第一条任务 index=1、未锁定", async () => {
  await withServer([Q("t1")], [T("t1")], async ({ base }) => {
    const st = await getJson(base, "/state");
    for (const k of ["id", "title", "index", "total", "locked", "snoozeCount", "final"]) {
      assert.ok(k in st, `/state 缺字段 ${k}`);
    }
    assert.equal(st.title, "任务-t1");
    assert.equal(st.index, 1);
    assert.equal(st.total, 1);
    assert.equal(st.locked, false);
    assert.equal(st.snoozeCount, 0);
    assert.equal(st.final, false);
  });
});

test(`距 DDL 不足 ${LOCK_BEFORE_MINUTES} 分钟：locked=true 且 lockReason=deadline`, async () => {
  const soon = inMin(LOCK_BEFORE_MINUTES - 10);
  await withServer([Q("t1", { due_at: soon })], [T("t1", { due_at: soon })], async ({ base }) => {
    const st = await getJson(base, "/state");
    assert.equal(st.locked, true);
    assert.equal(st.lockReason, "deadline");
  });
});

/* ================= 温和期动作 ================= */

test("温和期：snooze 不需要答题，直接设置提醒", async () => {
  await withServer([Q("t1")], [T("t1")], async ({ base }) => {
    const r = await postJson(base, "/action", { type: "snooze" });
    assert.equal(r.ok, true);
    assert.equal(r.snoozed, true);
  });
});

/* ================= 追杀页 ================= */

test("追杀页：snooze 被拒，只有 ack（且要答题）", async () => {
  await withServer([Q("t1", { final: true, mode: "chase" })], [T("t1")], async ({ base }) => {
    const r = await postJson(base, "/action", { type: "snooze" });
    assert.equal(r.ok, false, "追杀页没有延后这个选项");
    assert.equal(r.lockReason, "chase");
    assert.match(r.message, /没有别的选项/);
  });
});

/* ================= 门禁答题 ================= */

test("追杀页门禁：答错 gate=challenge、答对通过、同一个 challengeId 重放无效", async () => {
  await withServer([Q("t1", { final: true, mode: "chase" })], [T("t1")], async ({ base }) => {
    // 追杀页只有一个动作，且必须先答题
    const q = await getJson(base, "/challenge?for=ack");
    assert.ok(q.id, "应当发一道题");
    assert.ok(q.text, "题目要带算式文本");
    assert.ok(!("answer" in q), "答案不许下发给客户端，判题只能在服务端");

    const bad = await postJson(base, "/action", { type: "ack", challengeId: q.id, answer: solve(q.text) + 1 });
    assert.equal(bad.ok, false);
    assert.equal(bad.gate, "challenge");
    assert.match(bad.message, /先把题算对/);

    // 同一个 challengeId 换正确答案重放：题目已被作废，不许放行
    const replay = await postJson(base, "/action", { type: "ack", challengeId: q.id, answer: solve(q.text) });
    assert.equal(replay.ok, false, "一次性题目用过即废，重放不放行");

    // 重新取题，答对
    const q2 = await getJson(base, "/challenge?for=ack");
    const good = await postJson(base, "/action", { type: "ack", challengeId: q2.id, answer: solve(q2.text) });
    assert.equal(good.ok, true, "答对应当放行");
  });
});

test("门禁：不存在的 challengeId 不放行", async () => {
  await withServer([Q("t1", { final: true, mode: "chase" })], [T("t1")], async ({ base }) => {
    const r = await postJson(base, "/action", { type: "ack", challengeId: "编的", answer: 1 });
    assert.equal(r.ok, false);
  });
});

/* ================= 队列推进 ================= */

test("队列 3 条：处理完第 1 条后 index 前进到 2，total 保持 3", async () => {
  await withServer(
    [Q("t1"), Q("t2"), Q("t3")],
    [T("t1"), T("t2"), T("t3")],
    async ({ base }) => {
      const before = await getJson(base, "/state");
      assert.equal(before.index, 1);
      assert.equal(before.total, 3);

      // 弹窗里没有「完成」按钮 —— 完成只能在面板点（remind 会拒绝 done）。
      // 这里用「我这就去做」(ack)：进入承诺静默期，算作本轮处理完毕，队列前进一条。
      const r = await postJson(base, "/action", { type: "ack" });
      assert.equal(r.ok, true, `ack 失败：${JSON.stringify(r)}`);

      const after = await getJson(base, "/state");
      assert.equal(after.index, 2, "处理完一条应当前进");
      assert.equal(after.total, 3);
      assert.equal(after.title, "任务-t2", "现在应当停在第 2 条上");
    }
  );
});

test("弹窗不许记账：「完成」只能回面板点，remind 会拒绝 done", async () => {
  await withServer([Q("t1")], [T("t1")], async ({ base }) => {
    const r = await postJson(base, "/action", { type: "done", id: "t1" });
    assert.equal(r.ok, false, "弹窗不该能记完成");
    assert.match(r.message, /回面板/);
    assert.equal(s.readTasks()[0].status, "pending", "库里状态一个字节都不许动");
  });
});

test("final 弹窗过了截止时间会自己撤，不再永远挂着", async () => {
  // 回归：曾经 final 模式完全不设超时，一条 12:00 截止的任务
  // 弹窗从 11:02 一直挂到 14:00（逾期两小时）还在。
  const overdue = inMin(-60);
  s.writeTasks([T("t1", { due_at: overdue })]);
  const qPath = join(s.root, "final-overdue.json");
  writeFileSync(qPath, JSON.stringify([Q("t1", { final: true, due_at: overdue })], null, 2), "utf8");

  const bg = s.spawnBg("remind.mjs", ["--queue", qPath, "--port", "0", "--no-open"]);
  try {
    await waitFor(() => /127\.0\.0\.1:\d+/.test(bg.stdout), 20000);
    // 已逾期时只等 1 秒就撤
    await waitFor(() => bg.child.exitCode !== null, 10000);
    assert.equal(bg.child.exitCode, 0);
  } finally {
    bg.kill();
  }
});

/* ================= 自检 ================= */

test("remind.mjs --selftest 退出码 0 且不写库", () => {
  const qPath = join(s.root, "selftest-queue.json");
  writeFileSync(qPath, JSON.stringify([Q("t1", { due_at: inMin(180) })], null, 2), "utf8");
  const r = s.run("remind.mjs", ["--selftest", "--queue", qPath], { timeout: 30000 });
  assert.equal(r.code, 0, `自检未通过：\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /自检全部通过/);
  assert.equal(s.exists("tasks.jsonl"), false, "selftest 走 demo 分支，不该写库");
});
