/**
 * 端到端管道测试：
 *   剪贴板队列 → clip.mjs drain（归档）→ Agent 抽取产物 batch.json → tasks.mjs save
 *   → tasks.mjs due → 队列文件（弹窗唯一输入口）
 *
 * 时钟说明：clip.mjs 与 tasks.mjs save 都不认 --now（只有 due 认），
 * 所以队列时间戳与截止时间用 Date.now() 现算的绝对毫秒构造，而不是写死某一天 ——
 * 写死会让这份测试在几周后自己变红。due 的 --now 用同一时刻换算出的北京时间串。
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSandbox } from "./helpers/sandbox.mjs";

const s = makeSandbox();
after(() => s.destroy());

const MAX_AGE_H = 12; // clip.mjs L41 --max-age-hours 默认
const MAX_PAST_HOURS = 12; // tasks.mjs 护栏（reminder-nodes.json maxPastHours）
const TITLE_MAX = 60;

function fresh() {
  rmSync(s.data, { recursive: true, force: true });
  mkdirSync(s.data, { recursive: true });
}
beforeEach(fresh);

/** 毫秒时间戳 → 北京时间 "YYYY-MM-DD HH:mm"（--now 只认这个格式） */
function bjStamp(ms) {
  const d = new Date(ms + 8 * 3600e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 造一条剪贴板队列记录（字段与 clipd.ps1 写的一致：ts, sha, via, src_app, src_window, text） */
function queueRow(text, over = {}) {
  return {
    ts: new Date().toISOString(),
    sha: "sha-" + text.slice(0, 8),
    via: "clipboard",
    src_app: "微信",
    src_window: "班级通知群",
    text,
    ...over,
  };
}

const NOTICES = [
  "【学习通】本周五 18:00 前提交实验报告，逾期不收",
  "班级通知：11 月 20 日 10:00 前把四六级报名费交给班长",
  "教务处：下周三前完成论文提纲并交导师审阅",
  "提醒：明天上午 9:00 参加线上讲座，记得签到",
  "社团：本周日 20:00 前把海报设计稿发到群里",
];

/* ================= 主链路 ================= */

test("端到端：队列 → drain 归档 → save → due → 可直接被弹窗消费", () => {
  const dueAt = new Date(Date.now() + 10 * 24 * 3600e3).toISOString(); // 10 天后截止（v2 会排 today/3d/1d/6h/3h/追杀）
  s.writeQueue(NOTICES.map((t) => queueRow(t)));

  /* --- 1. drain --- */
  const outFile = join(s.root, "drained.json");
  const d = s.run("clip.mjs", ["drain", "--out", outFile]);
  assert.equal(d.code, 0, `drain 失败：${d.stderr}`);
  assert.match(d.stdout, /取走 5 条/);

  const drained = JSON.parse(readFileSync(outFile, "utf8"));
  assert.equal(drained.length, 5, "5 条通知都要取出来");
  for (const it of drained) {
    assert.deepEqual(
      Object.keys(it).sort(),
      ["sha", "src_app", "src_window", "text", "ts", "via"],
      "drain 输出字段是管道契约"
    );
    assert.ok(NOTICES.includes(it.text), "原文必须完整带出来");
  }
  assert.equal(drained[0].src_app, "微信");
  assert.equal(drained[0].via, "clipboard");

  /* --- 2. 归档 --- */
  assert.equal(s.exists("queue.jsonl"), false, "drain 是「取走」：原队列文件应当已被移走");
  const archived = s.listFiles("archive");
  assert.equal(archived.length, 1, "archive/ 下应当出现一份归档");
  assert.match(archived[0], /^queue-.*\.jsonl$/, "归档命名必须带 queue- 前缀");

  /* --- 3. 模拟 Agent 抽取结果，落库 --- */
  const batch = drained.map((it, i) => ({
    title: `待办 ${i + 1}`,
    action: "去做",
    due_at: dueAt,
    source_text: it.text,
    source_app: it.src_app,
    source_window: it.src_window,
    confidence: 0.8,
  }));
  const batchPath = s.writeBatch(batch);
  const sv = s.run("tasks.mjs", ["save", "--file", batchPath]);
  assert.equal(sv.code, 0, `save 失败：${sv.stderr}`);
  assert.match(sv.stdout, /已保存 5 条/);
  const lib = s.readTasks();
  assert.equal(lib.length, 5);

  /* --- 4. due 产出弹窗队列 --- */
  // v2 没有「创建即提醒」的 today 档，把时钟推到 DDL 前 90 分钟：
  // 6h / 3h 都已过点（命中温和），追杀（DDL−60）还没到
  const t1 = bjStamp(Date.parse(dueAt) - 90 * 60e3);
  const q2 = join(s.root, "remind-queue.json");
  const du = s.run("tasks.mjs", ["due", "--json", "--now", t1, "--out", q2]);
  assert.equal(du.code, 0, `due 失败：${du.stderr}`);

  const queued = JSON.parse(readFileSync(q2, "utf8"));
  assert.equal(queued.length, 5, "5 条都该到点弹出来");

  const libIds = new Set(lib.map((r) => r.id));
  for (const item of queued) {
    assert.deepEqual(
      Object.keys(item).sort(),
      ["action", "chase_at", "chase_text", "due_at", "final", "group_at", "group_id", "group_items", "id", "label", "label_kind", "missed", "mode", "next_at", "parent_title", "title"],
      "弹窗消费的字段必须齐全"
    );
    assert.ok(libIds.has(item.id), `id ${item.id} 必须能在库里找到`);
    assert.ok(item.label, "label 不能空");
    assert.ok(item.label_kind, "label_kind 不能空");
    assert.equal(typeof item.final, "boolean");
    assert.equal(item.due_at, dueAt);
  }
});

/* ================= 已知行为：第二次 drain ================= */

test("已知行为：未到巡检间隔时第二次 drain 返回空（当前没有 --force 可绕过）", () => {
  // 现状（clip.mjs L160-165）：drain 通过后会写 settings.json 的 lastProcessedAt，
  // 闸门是「距上次不足 intervalMinutes - 1 分钟就跳过」。出厂 intervalMinutes=30，
  // 所以紧接着的第二次 drain 一定被跳过，且**不消费队列、不归档**。
  // clip.mjs 里既没有 --force 也没有 --now，测试无法把时钟推快，只能如实断言这个行为。
  // 将来若加了 --force（或可注入时钟），把这条改成「强行 drain 能取到」即可。
  s.writeQueue([queueRow(NOTICES[0])]);

  const first = s.run("clip.mjs", ["drain", "--out", join(s.root, "a.json")]);
  assert.equal(first.code, 0);
  assert.match(first.stdout, /取走 1 条/);

  s.writeQueue([queueRow(NOTICES[1])]); // 又攒了一条新的
  const second = s.run("clip.mjs", ["drain", "--out", join(s.root, "b.json")]);
  assert.equal(second.code, 0, "被跳过不是错误，退出码仍是 0");
  assert.match(second.stdout, /还没到设定的巡检间隔，本轮跳过/);
  assert.deepEqual(JSON.parse(readFileSync(join(s.root, "b.json"), "utf8")), [], "跳过时输出空数组");
  assert.equal(s.exists("queue.jsonl"), true, "跳过时不许动队列");
  assert.equal(s.listFiles("archive").length, 1, "跳过时不产生新归档");
});

/* ================= batch 输入健壮性 ================= */

test("batch.json 带 UTF-8 BOM 也能正常读", () => {
  const p = join(s.root, "bom.json");
  const rows = [{ title: "带 BOM 的一批", due_at: new Date(Date.now() + 3 * 3600e3).toISOString() }];
  writeFileSync(p, "\uFEFF" + JSON.stringify(rows, null, 2), "utf8");

  const r = s.run("tasks.mjs", ["save", "--file", p]);
  assert.equal(r.code, 0, `BOM 不该让 save 失败：${r.stderr}`);
  assert.equal(s.readTasks().length, 1);
});

test("batch.json 是坏 JSON -> 报错退出，库不出现半条记录", () => {
  const p = join(s.root, "bad.json");
  writeFileSync(p, "{ 这不是 JSON", "utf8");
  const r = s.run("tasks.mjs", ["save", "--file", p]);
  assert.equal(r.code, 1);
  assert.equal(s.readTasks().length, 0);
});

test("超长 source_text（10 万字符）不崩，落库标题仍被截到 60 字", () => {
  const huge = "通".repeat(100000);
  const p = s.writeBatch([
    { title: "长文里的一件事", source_text: huge, due_at: new Date(Date.now() + 3 * 3600e3).toISOString() },
  ]);
  const r = s.run("tasks.mjs", ["save", "--file", p]);
  assert.equal(r.code, 0, `超长输入不该崩：${r.stderr}`);
  assert.equal(r.error, null);

  const row = s.readTasks()[0];
  assert.equal(row.title, "长文里的一件事");
  assert.ok(row.title.length <= TITLE_MAX, `标题必须 <= ${TITLE_MAX} 字`);
  assert.equal(row.source_text.length, huge.length, "原文本身不该被悄悄改短");
});

/* ================= 过期丢弃（与护栏呼应） ================= */

test("drain 会丢掉超过 max-age-hours 的陈旧条目", () => {
  const stale = queueRow(NOTICES[0], {
    ts: new Date(Date.now() - (MAX_AGE_H + 2) * 3600e3).toISOString(),
  });
  const fresh = queueRow(NOTICES[1]);
  s.writeQueue([stale, fresh]);

  const out = join(s.root, "aged.json");
  const r = s.run("clip.mjs", ["drain", "--out", out]);
  assert.equal(r.code, 0);
  const items = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(items.length, 1, `超过 ${MAX_AGE_H} 小时的条目应当被丢掉`);
  assert.equal(items[0].text, NOTICES[1]);
});

test("护栏与 drain 的一致性：drain 放行但 save 仍会拦下真正过期的截止时间", () => {
  const past = new Date(Date.now() - (MAX_PAST_HOURS + 1) * 3600e3).toISOString();
  const p = s.writeBatch([{ title: "早该交了的", due_at: past }]);
  const r = s.run("tasks.mjs", ["save", "--file", p]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /护栏拦下 1 条/);
  assert.equal(s.readTasks().length, 0);
});
