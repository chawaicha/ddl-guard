/**
 * 灰字日期换算的回归测试。
 * 用线上真实数据（2026-11 那批）当固定样本，基准 = 任务的 created_at。
 *
 *   node scripts/tests/dates.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
// 应用目录的 package.json 是 type:module，但 dates.js 是给浏览器 <script src> 用的
// 普通脚本（无 import/export）。用 vm 在独立上下文里跑一遍，取它挂出来的全局对象。
const sandbox = {};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(HERE, "..", "..", "assets", "dates.js"), "utf8"), sandbox);
const { humanize, dropDueEcho } = sandbox.DDLDates;

/** 2026-11-18 周三 15:00（北京）—— 用户看到截图的那天 */
const NOW = Date.UTC(2026, 10, 18, 7, 0, 0);

const bj = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h - 8, mi, 0);

test("截图那条：11-15 写的「下周四」→ 今天看是「明天」", () => {
  const src = "下周四下午的实验课地点改到二教 305，上课时带上上次的需求文档打印稿";
  const out = humanize(src, bj(2026, 11, 15, 23, 51), NOW);
  assert.equal(out, "明天下午的实验课地点改到二教 305，上课时带上上次的需求文档打印稿");
});

test("「下周一」5 天后 → 仍是「下周一」", () => {
  assert.equal(humanize("下周一中午 12:30", bj(2026, 11, 16, 14, 31), NOW), "下周一中午 12:30");
});

test("已经过去的「明天」→ 说清是哪天", () => {
  assert.equal(humanize("明天 10:00 到二教 305 参加班级大扫除", bj(2026, 11, 15, 21, 39), NOW), "前天 10:00 到二教 305 参加班级大扫除");
});

test("「这周日」跨周 → 「上周日」", () => {
  assert.equal(humanize("这周日晚上 20:00 之前", bj(2026, 11, 9, 18, 0), NOW), "上周日晚上 20:00 之前");
});

test("「本周五」2 天后 → 「后天」", () => {
  assert.equal(humanize("本周五下午 16:00 交纸质页", bj(2026, 11, 16, 14, 31), NOW), "后天下午 16:00 交纸质页");
});

test("周期任务「每周二」不动", () => {
  assert.equal(humanize("每周二 19:00 开会", bj(2026, 11, 17, 22, 24), NOW), "每周二 19:00 开会");
});

test("完整日期「2026年11月17日」→ 「昨天」", () => {
  assert.equal(humanize("2026年11月17日 10:32 前上报", bj(2026, 11, 17, 11, 31), NOW), "昨天 10:32 前上报");
});

test("斜杠日期「11/16」→ 具体日期", () => {
  assert.equal(humanize("原定 11/16 17:00 前完成", bj(2026, 11, 17, 10, 11), NOW), "原定 前天 17:00 前完成");
});

test("跨周判断：今天周日，明天是周一 → 说「明天」不说「下周一」", () => {
  const sunday = Date.UTC(2026, 10, 22, 6, 0, 0); // 2026-11-22 周日 14:00 北京
  assert.equal(humanize("下周一上午体检", bj(2026, 11, 22, 9, 0), sunday), "明天上午体检");
});

test("超过下周 → 写具体日期", () => {
  assert.equal(humanize("12月25日前提交", bj(2026, 11, 18, 9, 0), NOW), "12月25日前提交");
  assert.equal(humanize("2027年1月3日前提交", bj(2026, 11, 18, 9, 0), NOW), "2027年1月3日前提交");
});

test("同一天 → 「今天」", () => {
  assert.equal(humanize("明天早上 8 点集合", bj(2026, 11, 17, 20, 0), NOW), "今天早上 8 点集合");
});

test("不误伤：时间、房号、无日期文本", () => {
  assert.equal(humanize("10:15 前交到 A 栋 204", bj(2026, 11, 17, 10, 0), NOW), "10:15 前交到 A 栋 204");
  assert.equal(humanize("在学习通提交第三章作业，逾期扣平时分5分", bj(2026, 11, 6, 16, 29), NOW),
    "在学习通提交第三章作业，逾期扣平时分5分");
  assert.equal(humanize("", bj(2026, 11, 6, 16, 29), NOW), "");
});

test("一句话里多处日期，全部换算", () => {
  const out = humanize("下周三前交初稿，下周四晚 22:00 前定稿", bj(2026, 11, 15, 23, 0), NOW);
  assert.equal(out, "今天前交初稿，明天晚上 22:00 前定稿");
});

test("没有 created_at 时退回用今天当基准，不崩", () => {
  const out = humanize("明天交作业", NaN, NOW);
  assert.equal(out, "明天交作业");
});

/* ===== 正文里与截止时刻重复的裸时刻：直接删（右侧已有完整时间） ===== */

test("dropDueEcho：与截止时刻一致的裸时刻删掉", () => {
  const due = bj(2026, 11, 25, 14, 0);
  assert.equal(
    dropDueEcho("下午 14:00 到操场集合参加体测，自带水，别迟到", due),
    "到操场集合参加体测，自带水，别迟到"
  );
  assert.equal(dropDueEcho("14:00 前把材料交到 305", due), "把材料交到 305");
  assert.equal(dropDueEcho("8 点集合，别迟到", bj(2026, 11, 25, 8, 0)), "集合，别迟到");
});

test("dropDueEcho：不动的几种情况", () => {
  const due = bj(2026, 11, 25, 14, 0);
  assert.equal(dropDueEcho("明天 14:00 到操场集合", due), "明天 14:00 到操场集合", "带日期前缀不碰");
  assert.equal(dropDueEcho("晚上 20:00 开会", due), "晚上 20:00 开会", "时分不一致不碰");
  assert.equal(dropDueEcho("下午 14:00 集合", 0), "下午 14:00 集合", "没有截止时间不碰");
  assert.equal(dropDueEcho("下午 14:00", due), "下午 14:00", "删空就退回原文");
});

test("组合：先按今天换算日期，再删掉与截止重复的时刻", () => {
  const due = bj(2026, 11, 25, 14, 0);
  const h = humanize("下午 14:00 到操场集合参加体测", bj(2026, 11, 17, 10, 11), NOW);
  assert.equal(dropDueEcho(h, due), "到操场集合参加体测");
});
