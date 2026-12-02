/**
 * 故障注入：库连不上、配置文件损坏、数据行损坏、磁盘写不进去。
 *
 * 这些场景的共同要求是「失败要吵，不能装作成功」——
 * 防漏工具最怕的就是静默失败：用户以为记下了，其实什么都没存。
 *
 * 注意本文件里有两个测试**故意**把 SUPABASE_URL 指回环境里（指向必然拒绝的 127.0.0.1:9），
 * 为的是验证「库连不上时的行为」。其余测试仍走本地 JSONL。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { makeSandbox } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(async () => {
  await new Promise((r) => setTimeout(r, 200));
  s.destroy();
});

// 必然连接被拒的地址（9 号端口是 discard 服务，本机不会有东西监听）
const DEAD_SUPABASE = { SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_KEY: "test-key-not-real" };

const DEFAULT_NEAR = [60, 30]; // reminder-nodes.json 的 nearNodes

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

const FAR_FUTURE = "2030-01-01T00:00:00.000Z";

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

/* ================= 库连不上 ================= */

test("Supabase 连不上：save 必须报错，且本地不会出现「半条」记录", () => {
  const p = s.writeBatch([{ title: "要写进远端的任务", due_at: FAR_FUTURE }]);
  const r = s.run("tasks.mjs", ["save", "--file", p], { env: DEAD_SUPABASE });

  assert.equal(r.code, 1, "写不进远端就该以失败退出");
  assert.match(r.stderr, /出错|Supabase|fetch|ECONNREFUSED/i);
  assert.equal(s.exists("tasks.jsonl"), false, "远端失败时不许在本地留半条");
});

test("Supabase 连不上：list 报错但不喷调用栈", () => {
  s.writeTasks([task("t1")]);
  const r = s.run("tasks.mjs", ["list", "--json"], { env: DEAD_SUPABASE });

  assert.equal(r.code, 1);
  assert.match(r.stderr, /出错/);
  assert.doesNotMatch(r.stderr, /\.mjs:\d+/, "只给人类看得懂的错误，不给栈");
});

/* ================= 配置文件损坏 ================= */

test(".cols.json 写坏成不完整 JSON：不崩，当作「没缓存」重新探测", () => {
  s.writeTasks([task("t1")]);
  s.writeRaw(".cols.json", "{");

  const r = s.run("tasks.mjs", ["list", "--json"], { env: DEAD_SUPABASE });
  assert.equal(r.error, null, "不许因配置文件损坏而进程崩溃");
  assert.ok(r.code === 1 || r.code === 0, "可以失败，但不能是崩溃");
  assert.doesNotMatch(r.stderr, /\.mjs:\d+/);
  // 关键在于没抛 SyntaxError 之类的未捕获异常
  assert.doesNotMatch(r.stderr, /Unexpected end of JSON|SyntaxError/);
});

test("settings.json 写坏：回落出厂默认临期档，而不是抛错", () => {
  s.writeRaw("settings.json", "{ 这不是 JSON");
  const p = s.writeBatch([{ title: "默认节奏", due_at: "2030-06-01T12:00:00.000Z" }]);
  const r = s.run("tasks.mjs", ["save", "--file", p]);

  assert.equal(r.code, 0, `settings 坏了不该拦住保存：${r.stderr}`);
  const row = s.readTasks()[0];
  const kinds = row.remind_plan.map((n) => String(n.kind));
  // v2 出厂节点：6 小时 / 3 小时 + 追杀；settings 坏了也必须能退回到这套默认
  assert.ok(kinds.includes("h6") && kinds.includes("h3"), `应当出现 6h/3h，实际 ${JSON.stringify(kinds)}`);
  assert.ok(kinds.includes("chase"), `必须有一条追杀节点，实际 ${JSON.stringify(kinds)}`);
});

test("tasks.jsonl 中间夹一行坏 JSON：只跳过坏行，其余照常列出", () => {
  const good1 = JSON.stringify(task("t1", { title: "好任务一" }));
  const good2 = JSON.stringify(task("t2", { title: "好任务二" }));
  s.writeRaw("tasks.jsonl", [good1, "{ 这行坏了", good2, ""].join("\n"));

  const r = s.run("tasks.mjs", ["list", "--json"]);
  assert.equal(r.code, 0, `坏行不该让 list 整个失败：${r.stderr}`);
  const arr = s.json(r);
  assert.equal(arr.length, 2, "两条好记录都要在");
  assert.deepEqual(
    arr.map((t) => t.title).sort(),
    ["好任务一", "好任务二"] // 按码点排：一(U+4E00) < 二(U+4E8C)
  );
});

test("tasks.jsonl 整行坏掉也不影响 due 等其他命令", () => {
  s.writeRaw("tasks.jsonl", ["{坏", "{也坏", ""].join("\n"));
  const r = s.run("tasks.mjs", ["due", "--json", "--now", "2026-11-18 10:00"]);
  assert.equal(r.code, 0);
  assert.deepEqual(s.json(r), [], "没有可解析的任务 -> 空队列，而不是崩");
});

/* ================= 写不进去 ================= */

test("库文件只读：写失败必须有明确报错，不许静默返回成功", () => {
  s.writeTasks([task("t1")]);
  const file = s.dataPath("tasks.jsonl");
  chmodSync(file, 0o444); // Windows 上等价于置「只读」位

  try {
    const r = s.run("tasks.mjs", ["done", "t1"]);
    assert.equal(r.code, 1, "写不进去就必须以失败退出");
    assert.match(r.stderr, /出错/, "必须给出人类可读的错误");
    assert.doesNotMatch(r.stderr, /\.mjs:\d+/, "不给调用栈");
    // 文件内容不许被改坏
    assert.equal(s.readTasks()[0].status, "pending");
  } finally {
    chmodSync(file, 0o666); // 复原，否则沙箱清理会失败
  }
});

test("数据目录不存在时能自动建出来（首次运行不该失败）", () => {
  rmSync(s.data, { recursive: true, force: true });
  const p = s.writeBatch([{ title: "第一次运行", due_at: FAR_FUTURE }]);
  const r = s.run("tasks.mjs", ["save", "--file", p]);
  assert.equal(r.code, 0, `应当自动 mkdir：${r.stderr}`);
  assert.equal(s.readTasks().length, 1);
});
