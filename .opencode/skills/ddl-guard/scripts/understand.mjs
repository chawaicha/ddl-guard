#!/usr/bin/env node
/**
 * 手动输入的统一理解引擎。
 *
 * 「复制即生成」那条路之所以抽得准，是因为它的规则全在
 * references/extraction-rules.md（外加 knowledge/校历.md 这类本校事实）。
 * 这里**不另写一套规则**：直接把同一份文件原样发给模型，
 * 只在用户消息前加一行 `MODE: 要填的字段`，走文件末尾「手动输入模式」那节。
 *
 * 所以改规则仍然只改 references/，两条路永远同步。
 *
 * 用法（调试）：
 *   node understand.mjs --text "第13周周五交报告" --want due
 *   node understand.mjs --text "提前两小时" --want remind --anchor "2026-11-25T20:00:00+08:00"
 *   node understand.mjs --text "周五下午交实验报告，命名班级-姓名-学号" --want task
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chat } from "./llm.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = join(HERE, "..", "references", "extraction-rules.md");
const KNOWLEDGE_DIR = join(HERE, "..", "knowledge");

const DAY = 864e5;
const pad2 = (n) => String(n).padStart(2, "0");
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

/** 北京时间「2026-11-24 14:10 星期二」，规则里的 {{NOW}} */
export function nowInBeijing(nowMs = Date.now()) {
  const d = new Date(nowMs + 8 * 3600e3);
  return (
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} 星期${WEEK[d.getUTCDay()]}（北京时间）`
  );
}

function loadKnowledge() {
  const files = ["校历.md", "提交渠道.md"];
  const parts = [];
  for (const f of files) {
    const fp = join(KNOWLEDGE_DIR, f);
    if (!existsSync(fp)) continue;
    const raw = readFileSync(fp, "utf8").replace(/^\uFEFF/, "").trim();
    if (raw) parts.push(raw);
  }
  if (!parts.length) return "";
  return "\n\n---\n\n# 参考知识（本校事实，时间换算以此为准）\n\n" + parts.join("\n\n---\n\n");
}

/** 每次都现读：改完 references/ 不用重启面板 */
export function systemPrompt(nowMs = Date.now()) {
  if (!existsSync(RULES_PATH)) {
    throw new Error(`规则文件不存在：${RULES_PATH}`);
  }
  const raw = readFileSync(RULES_PATH, "utf8").replace(/^\uFEFF/, "").replace(/\{\{NOW\}\}/g, nowInBeijing(nowMs));
  return raw + loadKnowledge();
}

/**
 * 「一句话记一条」用的精简规则（references/manual-extraction.md）。
 *
 * 全文版 6372 字是给「复制一条通知」用的：里面大段讲 task shape、输出示例、多事拆分，
 * 手动输入一个都用不上，带着它们模型会先想 6000 字才开口 —— 实测 15~35 秒，
 * 而面板只等 12 秒，于是每次都在超时里降级成规则兜底，用户看到的永远是
 * 「标题是一整句、详细说明空、核对项空、温和提醒空」。
 * 换成精简版后实测 4.3 秒、384 token。
 */
const MANUAL_RULES_PATH = join(HERE, "..", "references", "manual-extraction.md");

export function manualPrompt(nowMs = Date.now(), text = "") {
  if (!existsSync(MANUAL_RULES_PATH)) return systemPrompt(nowMs);
  const raw = readFileSync(MANUAL_RULES_PATH, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\{\{NOW\}\}/g, nowInBeijing(nowMs));
  // 只有「第 N 周 / 调休 / 放假」这类说法才需要本校校历；其余不带，省 prompt 也省思考
  const needCal = /第\s*[0-9零一二三四五六七八九十]{1,3}\s*周|调休|补课|放假|假期/.test(String(text || ""));
  return needCal ? raw + loadKnowledge() : raw;
}

/** 模型偶尔会包 ``` 或包成 {"tasks":[...]}，都拆开 */
function pickJson(content) {
  const s = String(content || "").trim();
  const tryParse = (t) => {
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  };
  let j = tryParse(s);
  if (!j) {
    const code = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (code) j = tryParse(code[1].trim());
  }
  if (!j) {
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a >= 0 && b > a) j = tryParse(s.slice(a, b + 1));
  }
  if (!j || typeof j !== "object") return {};
  if (Array.isArray(j)) return j[0] || {};
  if (Array.isArray(j.tasks)) return j.tasks[0] || {};
  return j;
}

/** ISO / 「2026-11-25 08:00」都收；不带时区的按北京时间 */
function isoMs(v, nowMs) {
  const s = String(v ?? "").trim();
  if (!s || s === "null" || s === "undefined") return null;
  let t = Date.parse(s);
  if (!Number.isFinite(t)) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(s);
    if (m) {
      t = Date.parse(
        `${m[1]}-${pad2(m[2])}-${pad2(m[3])}T${pad2(m[4])}:${m[5]}:00+08:00`
      );
    }
  }
  if (!Number.isFinite(t)) return null;
  // 明显离谱的不收（模型偶尔会算错年份）。过去一年内的时间要收：
  // 「第 11 周周一」这种已经在过去的说法，宁可原样落成过去时刻让前端提示，也不静默顺延
  if (t < nowMs - 370 * DAY || t > nowMs + 3 * 365 * DAY) return null;
  return t;
}

function toIso(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * 读一句话。
 * @param {string} text 用户原话
 * @param {{want?: string[], nowMs?: number, anchorMs?: number, timeoutMs?: number, maxTokens?: number, attempts?: number}} opt
 *   want: due | remind | chase | checks | task（可多个）
 * @returns {Promise<object>} 规整后的字段；失败抛错，由调用方兜底
 */
export async function understand(text, opt = {}) {
  const nowMs = Number(opt.nowMs) || Date.now();
  const asked = (Array.isArray(opt.want) && opt.want.length ? opt.want : ["task"]).map(String);
  // 「task」是整套：内容、时间、核对、追杀一次问清，别让模型按字段割裂着答
  const set = new Set(asked);
  if (set.has("task")) {
    set.add("due");
    set.add("checks");
    set.add("chase");
    set.add("remind"); // 「提前两小时提醒我」也属于一句话里的内容，不能漏
  }
  const want = [...set];
  const anchorMs = Number(opt.anchorMs) || 0;
  const raw = String(text || "").trim().slice(0, 600);
  if (!raw) throw new Error("没有内容可解析");

  const head = [`MODE: ${want.join(",")}`];
  if (anchorMs) {
    const d = new Date(anchorMs + 8 * 3600e3);
    head.push(
      `截止时间：${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ` +
        `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}（北京时间）`
    );
  }
  const user = head.join("\n") + "\n\n" + raw;

  const t0 = Date.now();
  const r = await chat(
    [
      { role: "system", content: manualPrompt(nowMs, raw) },
      { role: "user", content: user },
    ],
    // 这个模型会先想很久（think 能吃掉几千 token），输出本身很短：
    // 精简 prompt 后实测 4~6 秒、384 token，maxTokens 给 4000 是留给思考起伏的余量
    // （给 2000 时实测出现过 finish=length、只有思考没有正文）。
    // 超时按实测最坏情况给 20 秒 —— 原来 12 秒短于模型实际耗时，等于每次都超时降级。
    // attempts 默认 1：交互路径要可预期的延迟，失败就让调用方本地兜底，不叠第二次超时。
    { json: true, temperature: 0.1, maxTokens: Number(opt.maxTokens) || 4000, timeoutMs: Number(opt.timeoutMs) || 20000, attempts: Number(opt.attempts) || 1 }
  );

  const j = pickJson(r.content);
  const dueMs = isoMs(j.due_at, nowMs);
  const remMs = isoMs(j.remind_at, nowMs);
  let offMin = Math.round(Number(j.remind_offset_minutes));
  if (!Number.isFinite(offMin) || offMin <= 0 || offMin > 7 * 1440) offMin = null;
  let chase = Math.round(Number(j.chase_minutes));
  if (!Number.isFinite(chase) || chase < 5 || chase > 7 * 1440) chase = null;

  const title = String(j.title ?? "").trim();
  const detail = String(j.detail ?? "").trim();
  const checks = (Array.isArray(j.checks) ? j.checks : [])
    .map((c) => String(c ?? "").trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((c) => c.slice(0, 40));

  return {
    ok: true,
    title: title ? title.slice(0, 60) : null,
    detail: detail ? detail.slice(0, 200) : null,
    due_at: toIso(dueMs),
    due_text: String(j.due_text ?? "").trim().slice(0, 60) || (dueMs ? null : null),
    remind_at: toIso(remMs),
    remind_offset_minutes: offMin,
    chase_minutes: chase,
    checks,
    confidence: Number(j.confidence) || 0,
    ms: Date.now() - t0,
    model_ms: r.ms,
    want,
  };
}

/* ---------------- 自检 ---------------- */
const isMain = (() => {
  try {
    return !!process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
  } catch {
    return false;
  }
})();
if (isMain) {
  const argOf = (n) => {
    const i = process.argv.indexOf(n);
    const v = i >= 0 ? process.argv[i + 1] : null;
    return v && !v.startsWith("--") ? v : null;
  };
  const text = argOf("--text") || "";
  const want = (argOf("--want") || "task").split(",").map((s) => s.trim()).filter(Boolean);
  const nowArg = argOf("--now");
  const nowMs = nowArg ? Date.parse(String(nowArg).replace(" ", "T") + "+08:00") : Date.now();
  const anchorArg = argOf("--anchor");
  const anchorMs = anchorArg ? Date.parse(anchorArg) : 0;
  if (process.argv.includes("--show-prompt")) {
    process.stdout.write(systemPrompt(nowMs) + "\n");
  } else if (!text) {
    console.error("用法：node understand.mjs --text \"第13周周五交报告\" --want due [--now 2026-11-24 14:00] [--anchor ISO]");
    process.exit(1);
  } else {
    const out = await understand(text, { want, nowMs, anchorMs });
    console.log(JSON.stringify(out, null, 2));
  }
}
