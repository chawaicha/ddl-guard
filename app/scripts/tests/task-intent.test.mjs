import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyClipboard } from "../task-intent.mjs";

const yes = [
  "周五下午5点前交实验报告到学习通",
  "明天上午10点在二教305开会，不准迟到",
  "记得带课本",
  "买牙膏",
  "取快递",
  "请大家今晚20:00前在群里接龙报名",
  "论文初稿下周三截止，必须打印",
  "今晚八点叫我",
];

const no = [
  "哈哈哈",
  "收到",
  "https://example.com",
  "www.example.com/a",
  "123456",
  "const x = 1;",
  "function f() { return 1; }",
  "谢谢老师",
  "在吗",
  "今天好累",
  "10:30",
  "Hello world",
  "password=abc123",
  "明天见",
  "在“待确认”页面勾选确认的任务，现在不会进到“已完成”列表里",
  "这个功能刷新后没显示",
  "把按钮改成蓝色",
];

test("任务/通知会被收下", () => {
  for (const s of yes) {
    const r = classifyClipboard(s);
    assert.equal(r.ok, true, `${s} 应该收：${r.reason}`);
  }
});

test("聊天/链接/代码/纯数字会被丢掉", () => {
  for (const s of no) {
    const r = classifyClipboard(s);
    assert.equal(r.ok, false, `${s} 应该丢：${r.reason}`);
  }
});

test("短动作可以收，但聊天客套不行", () => {
  assert.equal(classifyClipboard("交报名表").ok, true);
  assert.equal(classifyClipboard("请在系统里勾选确认选课").ok, true);
  assert.equal(classifyClipboard("晚安").ok, false);
  assert.equal(classifyClipboard("好的").ok, false);
});
