/**
 * 一句话时间解析（when.mjs）的回归用例。
 * 固定「现在」= 2026-11-24 11:00（周二，本机时区），避免跟着真实时间飘。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { parseWhen, whenText } from "../when.mjs";

const NOW = new Date(2026, 10, 24, 11, 0, 0, 0).getTime(); // 11/24 周二 11:00
const at = (s) => new Date(s).getTime();
const p = (raw, opt = {}) => parseWhen(raw, { nowMs: NOW, ...opt });

test("周五晚上七点半 → 本周五 19:30", () => {
  const r = p("周五晚上七点半");
  assert.equal(r.ok, true);
  assert.equal(r.ms, at(new Date(2026, 10, 27, 19, 30)));
  assert.match(r.text, /11\/27 19:30/);
});

test("明晚八点 → 次日 20:00（不是今天）", () => {
  const r = p("明晚八点");
  assert.equal(r.ms, at(new Date(2026, 10, 25, 20, 0)));
});

test("后天下午三点 → 第三天 15:00", () => {
  const r = p("后天下午三点");
  assert.equal(r.ms, at(new Date(2026, 10, 26, 15, 0)));
});

test("三天后 → 那天 23:59（截止默认当天结束）", () => {
  const r = p("三天后");
  assert.equal(r.ms, at(new Date(2026, 10, 27, 23, 59)));
});

test("这周内 → 本周日 23:59，周一为一周第一天", () => {
  const r = p("这周内");
  assert.equal(r.ms, at(new Date(2026, 10, 29, 23, 59)));
});

test("没写上下午的「六点」已过 → 按 18:00 算", () => {
  const r = p("六点");
  assert.equal(r.ms, at(new Date(2026, 10, 24, 18, 0)));
  assert.equal(r.shifted, true);
});

test("17:30 直读", () => {
  assert.equal(p("17:30").ms, at(new Date(2026, 10, 24, 17, 30)));
});

test("两小时后 → 现在 + 2 小时", () => {
  const r = p("两小时后");
  assert.equal(r.ms, NOW + 2 * 36e5);
});

test("提前两小时 → 锚截止，只能在提醒节点用", () => {
  const due = NOW + 6 * 36e5;
  const r = p("提前两小时", { mode: "remind", anchorMs: due });
  assert.equal(r.ok, true);
  assert.equal(r.kind, "off");
  assert.equal(r.ms, due - 2 * 36e5);
  const noAnchor = p("提前两小时", { mode: "remind" });
  assert.equal(noAnchor.ok, false);
  assert.equal(noAnchor.reason, "anchor");
  const onDue = p("提前两小时", { mode: "due" });
  assert.equal(onDue.ok, false);
  assert.equal(onDue.reason, "relative");
});

test("听不出来的说法明说没听懂，不猜", () => {
  for (const s of ["过几天", "尽快", "下周找时间", "月底之前", ""]) {
    const r = p(s);
    assert.equal(r.ok, false, s + " 不该被认出来");
  }
});

test("具体日期已经过去：给出落点但标 past，不静默顺延", () => {
  const r = p("11月20日 17:30");
  assert.equal(r.ok, true);
  assert.equal(r.past, true);
  assert.match(r.text, /已经过去了/);
});

test("ISO 与 datetime-local 直通", () => {
  assert.equal(p("2026-11-25T22:00").ms, at(new Date(2026, 10, 25, 22, 0)));
  assert.equal(p("2026-11-25 22:00").ms, at(new Date(2026, 10, 25, 22, 0)));
});

test("中文分数：七点四十五 / 九点三十七 / 十一点二十（不能退成 23:59）", () => {
  assert.equal(p("明天晚上七点四十五").ms, at(new Date(2026, 10, 25, 19, 45)));
  assert.equal(p("九点三十七").ms, at(new Date(2026, 10, 24, 21, 37)));
  assert.equal(p("今晚十一点二十").ms, at(new Date(2026, 10, 24, 23, 20)));
  assert.equal(p("明天下午三点十分").ms, at(new Date(2026, 10, 25, 15, 10)));
});

test("「十X」要读成十几，不是十：十一点二十 = 11:20", () => {
  const r = p("十一点二十");
  assert.equal(r.ms, at(new Date(2026, 10, 24, 11, 20)));
});

test("「零五」分钟：七点零五 = 07:05", () => {
  assert.equal(p("早上七点零五").ms, at(new Date(2026, 10, 25, 7, 5)));
});

test("whenText 给人看的落点", () => {
  assert.match(whenText(NOW + 2 * 36e5, NOW), /今天 13:00 · 还剩 2 小时/);
  assert.match(whenText(NOW - 36e5, NOW), /已经过去了/);
});
