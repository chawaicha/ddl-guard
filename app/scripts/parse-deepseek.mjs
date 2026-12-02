#!/usr/bin/env node
/**
 * 解析引擎：把一段通知读成结构化任务
 *
 * 模型调用统一走 scripts/llm.mjs（默认直连 DeepSeek），
 * 不再直连 api.deepseek.com —— 这里不持有任何厂商密钥。
 *
 * 它只负责「读文字 → 出 JSON」，不写库。写库交给 tasks.mjs，职责分开。
 *
 * 用法：
 *   node parse-deepseek.mjs --file notice.txt --out batch.json
 *   node parse-deepseek.mjs --text "下周三前交作业" --out batch.json
 *   Get-Content -Raw notice.txt | node parse-deepseek.mjs --out batch.json
 *   node parse-deepseek.mjs --file notice.txt --src-app 微信 --out batch.json
 *
 * --src-app / --src-window：剪贴板队列里记录的来源应用与窗口标题。
 * 只有解析这一步能把它带到下游（模型不负责产出来源），所以从队列来的文本必须带上。
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";
import { chat } from "./llm.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();

function argOf(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

function readInput() {
  const file = argOf("--file");
  if (file) return readFileSync(file, "utf8");
  const inline = argOf("--text");
  if (inline) return inline;
  if (!process.stdin.isTTY) {
    const piped = readFileSync(0, "utf8");
    if (piped.trim()) return piped;
  }
  throw new Error("没有拿到文本：用 --file / --text，或从标准输入传入");
}

/**
 * 北京时间（UTC+8）的「今天是几号星期几」，相对时间换算全靠它。
 * --now "2026-11-06 09:00" 可以把时间钉住，用于回归测试复现。
 */
function nowInBeijing() {
  const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
  const pad = (n) => String(n).padStart(2, "0");

  let d = null;
  const override = argOf("--now");
  if (override) {
    const parsed = new Date(String(override).replace(" ", "T") + "+08:00");
    if (!Number.isNaN(parsed.getTime())) d = new Date(parsed.getTime() + 8 * 3600e3);
  }
  if (!d) d = new Date(Date.now() + 8 * 3600e3);

  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} 星期${WEEK[d.getUTCDay()]}（北京时间）`
  );
}

// 规则原文住在 references/extraction-rules.md，脚本只负责读出来发过去。
const RULES_PATH = join(HERE, "..", "references", "extraction-rules.md");

function loadRules() {
  if (!existsSync(RULES_PATH)) {
    throw new Error(`规则文件不存在：${RULES_PATH}。规则必须放在 references/ 里，脚本不再内置。`);
  }
  const raw = readFileSync(RULES_PATH, "utf8").replace(/^\uFEFF/, "");
  return raw.replace(/\{\{NOW\}\}/g, nowInBeijing());
}

// 本地事实文件：校历、提交渠道这些「本校事实」住在 app/context/，
// 脚本只负责塞进 prompt，不解读、不硬编码任何日期。
const CONTEXT_DIR = join(HERE, "..", "context");

function loadContext() {
  const files = ["校历.md", "提交渠道.md"];
  const parts = [];
  for (const f of files) {
    const fp = join(CONTEXT_DIR, f);
    if (!existsSync(fp)) continue;
    const raw = readFileSync(fp, "utf8").replace(/^\uFEFF/, "").trim();
    if (raw) parts.push(raw);
  }
  if (!parts.length) return "";
  return "\n\n---\n\n# 参考知识（本校事实，日期换算以此为准）\n\n" + parts.join("\n\n---\n\n");
}

const SYSTEM_PROMPT = loadRules() + loadContext();

async function callModel(text, attempt = 1) {
  const r = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: text },
    ],
    { json: true, temperature: 0.1, maxTokens: 16000 }
  );

  let parsed;
  try {
    parsed = JSON.parse(r.content);
  } catch {
    if (attempt === 1) return callModel(text, 2);
    throw new Error(`模型输出的不是合法 JSON：${r.content.slice(0, 200)}`);
  }

  return Array.isArray(parsed) ? parsed : parsed.tasks || [];
}

async function main() {
  if (process.argv.includes("--show-prompt")) {
    process.stdout.write(SYSTEM_PROMPT + "\n");
    return;
  }
  const text = readInput().trim();
  if (!text) throw new Error("文本是空的");

  const tasks = await callModel(text);

  // 来源穿透：队列里的 src_app/src_window 在这里贴回每条任务，
  // 否则 tasks.mjs save 拿不到，面板会显示「来源未知」。
  const srcApp = argOf("--src-app");
  const srcWindow = argOf("--src-window");
  if (srcApp || srcWindow) {
    for (const t of tasks) {
      if (srcApp && !t.src_app) t.src_app = srcApp;
      if (srcWindow && !t.src_window) t.src_window = srcWindow;
    }
  }

  const json = JSON.stringify(tasks, null, 2);

  const out = argOf("--out");
  if (out) {
    const full = resolve(WORKSPACE, out);
    mkdirSync(dirname(full), { recursive: true });
    // 原文必须跟着任务一起落库：文件写成 {source_text, tasks}（tasks.mjs save 认这个形态），
    // 否则「复制即生成」的任务在详情里点「显示原文」永远是空的。
    writeFileSync(full, JSON.stringify({ source_text: text, tasks }, null, 2) + "\n", "utf8");
    console.error(`已写入 ${full}（${tasks.length} 条任务）`);
  } else {
    process.stdout.write(json + "\n");
  }
}

main().catch((e) => {
  console.error("解析失败：", e.message);
  process.exit(1);
});
