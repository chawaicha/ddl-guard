/**
 * panel.mjs 的 HTTP API（主控制台口 + 只读监督口）。
 *
 * 端口用随机高位端口，环境变量 DDLG_PANEL_PORT / DDLG_PUB_PORT 覆盖默认的 47823/47824，
 * 免得跟正在运行的真实面板抢端口。
 *
 * 已知限制：/s/<token> 的「正常渲染」要 Supabase 里有真数据，沙箱连不上库，
 * 所以那条只做「格式非法 -> 404」和「不泄漏调用栈」的断言，正例登记为 todo。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { makeSandbox, waitFor } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(async () => {
  await new Promise((r) => setTimeout(r, 300));
  s.destroy();
});

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

const TITLE_MAX = 60;

/** 避开 47823/47824 这类常被真实面板占用的端口 */
const randPort = () => 20000 + Math.floor(Math.random() * 30000);

function task(id, over = {}) {
  return {
    id,
    title: "任务-" + id,
    action: null,
    due_at: null,
    remind_plan: [],
    confidence: 0.8,
    source_text: "x",
    source_hash: "hash-" + id,
    status: "pending",
    snooze_count: 0,
    ...over,
  };
}

/** 起一个面板实例；端口撞车就换个端口重试 */
async function startPanel(tries = 3) {
  let last = "";
  for (let i = 0; i < tries; i++) {
    const port = randPort();
    const pubPort = randPort();
    const bg = s.spawnBg("panel.mjs", ["--no-open"], {
      env: { DDLG_PANEL_PORT: String(port), DDLG_PUB_PORT: String(pubPort) },
    });
    try {
      await waitFor(() => /面板已启动|已经有面板在跑/.test(bg.stdout), 15000);
    } catch {
      last = bg.stdout + bg.stderr;
      bg.kill();
      continue;
    }
    if (/已经有面板在跑/.test(bg.stdout)) {
      bg.kill();
      continue;
    }
    return {
      bg,
      port,
      pubPort,
      base: `http://127.0.0.1:${port}`,
      pubBase: `http://127.0.0.1:${pubPort}`,
    };
  }
  throw new Error(`面板起不来：${last}`);
}

/** 带超时的请求，避免测试卡死 */
const req = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
const postJson = (url, body) =>
  req(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** 跑完自动收工 */
async function withPanel(fn) {
  const p = await startPanel();
  try {
    return await fn(p);
  } finally {
    p.bg.kill();
  }
}

/* ================= 主口：/api/tasks ================= */

test("GET /api/tasks：返回 { ok:true, tasks:[...] }，内容来自本机任务库", async () => {
  s.writeTasks([task("t1", { title: "写论文提纲" }), task("t2", { title: "交实验报告" })]);
  await withPanel(async ({ base }) => {
    const res = await req(base + "/api/tasks");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.tasks), "tasks 必须是数组");
    assert.equal(body.tasks.length, 2);
    assert.deepEqual(
      body.tasks.map((t) => t.title).sort(),
      ["交实验报告", "写论文提纲"]
    );
    assert.ok(typeof body.now === "number", "附带一个时间戳，前端用来算「还剩多久」");
  });
});

/* ================= 主口：/api/action ================= */

test("POST /api/action：未知 type -> ok:false，且 HTTP 不是 500", async () => {
  s.writeTasks([task("t1")]);
  await withPanel(async ({ base }) => {
    const res = await postJson(base + "/api/action", { id: "t1", type: "天外飞仙" });
    assert.ok(res.status < 500, `未知操作不该报 5xx，实际 ${res.status}`);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.match(String(body.message), /未知操作/);
  });
});

test("POST /api/action：done -> undone 能改回待办并重新武装提醒", async () => {
  s.writeTasks([task("t1", { due_at: "2026-12-01T10:00:00.000Z" })]);
  await withPanel(async ({ base }) => {
    const d = await (await postJson(base + "/api/action", { id: "t1", type: "done" })).json();
    assert.equal(d.ok, true);
    assert.equal(s.readTasks()[0].status, "done", "先要真的标成完成");

    const u = await (await postJson(base + "/api/action", { id: "t1", type: "undone" })).json();
    assert.equal(u.ok, true, `撤回失败：${u.message || ""}`);
    const row = s.readTasks()[0];
    assert.equal(row.status, "pending");
    assert.equal(row.done_at ?? null, null);
    assert.ok(Array.isArray(row.remind_plan) && row.remind_plan.length > 0, "撤回后要重建提醒计划");
    assert.ok(row.remind_plan.every((n) => !n || n.sent === false), "所有节点重新武装");
  });
});

test("POST /api/action：缺 id 或 type -> 400", async () => {
  await withPanel(async ({ base }) => {
    const res = await postJson(base + "/api/action", {});
    assert.equal(res.status, 400);
    assert.equal((await res.json()).ok, false);
  });
});

/* ================= 非法 id ================= */

for (const [label, badId] of [
  ["路径穿越 ../x", "../x"],
  ["1000 字符的超长 id", "x".repeat(1000)],
  ["带换行的 id", "t1\nrm -rf /"],
]) {
  test(`POST /api/action 对${label}：不崩、不泄漏调用栈`, async () => {
    s.writeTasks([task("t1")]);
    await withPanel(async ({ base }) => {
      const res = await postJson(base + "/api/action", { id: badId, type: "done" });
      assert.ok(res.status < 500, `不该 5xx，实际 ${res.status}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      const msg = String(body.message || "");
      assert.doesNotMatch(msg, /\.mjs:\d+/, "不许把调用栈泄漏给客户端");
      assert.doesNotMatch(msg, /\bat\s+\w+\s+\(/, "不许把调用栈泄漏给客户端");
      // 库里那条任务一个字节都不该动
      assert.equal(s.readTasks()[0].status, "pending");
    });
  });
}

/* ================= 只读监督口 ================= */

test("只读口：/health 是 200，其余不带 token 的路径一律 404（/api/* 也不例外）", async () => {
  s.writeTasks([task("t1", { title: "秘密任务" })]);
  await withPanel(async ({ pubBase }) => {
    const health = await req(pubBase + "/health");
    assert.equal(health.status, 200);

    for (const path of ["/", "/api/tasks", "/api/action", "/api/purge-done", "/随便什么"]) {
      const res = await req(pubBase + path);
      assert.equal(res.status, 404, `只读口不该暴露 ${path}`);
      const text = await res.text();
      assert.ok(!text.includes("秘密任务"), "只读口不许漏出任务内容");
    }
  });
});

test("GET /s/<格式非法的 token> -> 404（不匹配 [A-Za-z0-9_-]{6,32}）", async () => {
  await withPanel(async ({ pubBase }) => {
    for (const bad of ["/s/ab", "/s/" + "x".repeat(40), "/s/有中文", "/s/has space"]) {
      const res = await req(pubBase + bad);
      assert.equal(res.status, 404, `${bad} 应当 404`);
    }
  });
});

test("GET /s/<token 合法但查不到> -> 不是 200，且不泄漏调用栈", async () => {
  await withPanel(async ({ pubBase }) => {
    // token 格式合法（12 字符 base64url），但沙箱里没有对应监督数据
    const res = await req(pubBase + "/s/AbCdEf123456");
    assert.notEqual(res.status, 200, "查不到就不该给 200");
    const text = await res.text();
    assert.doesNotMatch(text, /\.mjs:\d+/, "不许把调用栈吐给外部访客");
    assert.doesNotMatch(text, /SUPABASE|service_role/i, "不许泄漏内部配置线索");
  });
});

test.todo("GET /s/<正确 token> 只渲染该任务的监督页（需要可用的 Supabase 数据）", () => {
  // 现象：沙箱里没有 Supabase（三个环境变量被清空、也没有 .env），
  //       viewByToken 拿不到数据，只读口只能回 404/500，无法验证「只返回该任务」。
  // 要做这条，得在测试里起一个假的 Supabase REST（本地 http server）并按 supervise.mjs
  // 的查询形状返回数据 —— 那是独立的一步，先登记在这里。
});

/* ================= 启动行为 ================= */

test("面板 --no-open 启动时不弹窗口，并且两个口都在监听", async () => {
  await withPanel(async ({ base, pubBase, bg }) => {
    const a = await req(base + "/api/tasks");
    const b = await req(pubBase + "/health");
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.doesNotMatch(bg.stderr, /Edge|start http/i, "--no-open 下不该去拉浏览器");
  });
});
