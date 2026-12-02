#!/usr/bin/env node
/**
 * 统一模型出口（唯一允许调模型的地方）
 *
 * 两种接法，优先级从高到低：
 *   1. 环境变量 / ddl-guard/.env 里的 DDLG_LLM_*（可直接接 DeepSeek 等 OpenAI 兼容接口）
 *   2. DeepWorks 自带网关：凭证读运行时写下的 dth-auth.json
 *
 * 这样做的原因：
 *   - 不往仓库里塞任何密钥
 *   - 平台模式和直连模式共用同一个出口，业务代码不用改
 *
 * 用法：
 *   import { chat } from "./llm.mjs";
 *   const text = await chat([{ role: "user", content: "..." }]);
 *
 * 自检：
 *   node llm.mjs --selftest
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(HERE, "../../../..");
const ENV_FILE = join(WORKSPACE, "ddl-guard", ".env");

/** 只补 DDLG_*，且不覆盖已经存在的环境变量：这样 .env 和命令行两种方式都能用 */
function loadEnvFile() {
  if (!existsSync(ENV_FILE)) return;
  try {
    const raw = readFileSync(ENV_FILE, "utf8").replace(/^\uFEFF/, "");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const k = m[1];
      if (!k.startsWith("DDLG_")) continue;
      const v = m[2].trim().replace(/^["']|["']$/g, "");
      if (v && !process.env[k]) process.env[k] = v;
    }
  } catch {
    /* 没有 .env 或读不了，就走平台凭证 */
  }
}
loadEnvFile();

const GATEWAY = process.env.DDLG_LLM_BASE || "https://tokenhub.deepexios.cn/gateway/api/v1";
const MODEL = process.env.DDLG_LLM_MODEL || "DeepSeek-V4.1-Flash";
const TIMEOUT_MS = Number(process.env.DDLG_LLM_TIMEOUT_MS || 90000);

function authFileCandidates() {
  const list = [];
  if (process.env.DDLG_AUTH_FILE) list.push(process.env.DDLG_AUTH_FILE);
  if (process.env.APPDATA) {
    list.push(
      join(
        process.env.APPDATA,
        "com.deepexi.deepworks",
        "deepworks-engine-data",
        "config",
        "opencode",
        "deepworks-runtime",
        "dth-auth.json"
      )
    );
  }
  return list;
}

let _key = null;
export function loadKey() {
  if (_key) return _key;
  if (process.env.DDLG_LLM_KEY) {
    _key = process.env.DDLG_LLM_KEY.trim();
    return _key;
  }
  for (const p of authFileCandidates()) {
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
      const k = j?.dth?.key || j?.deepworks?.key || j?.key;
      if (k && String(k).trim()) {
        _key = String(k).trim();
        return _key;
      }
    } catch {
      /* 读不到就试下一个 */
    }
  }
  throw new Error("找不到 DeepWorks 模型凭证：请先在 DeepWorks 里登录，或设置 DDLG_LLM_KEY");
}

/**
 * 一次对话补全。messages 是 OpenAI 格式。
 * 返回纯文本；模型只吐了 reasoning 没吐正文时抛错（调用方可以重试或加大 maxTokens）。
 */
export async function chat(messages, { maxTokens = 1500, temperature = 0.2, json = false, model = MODEL, timeoutMs = TIMEOUT_MS, attempts = 2 } = {}) {
  const key = loadKey();
  const body = {
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
    stream: false,
  };
  if (json) body.response_format = { type: "json_object" };

  const t0 = Date.now();
  let lastErr = null;
  // 截断时自动放大 maxTokens 重来一次；交互路径可以传 attempts:1 把延迟锁在 timeoutMs 内
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(`${GATEWAY}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(attempt === 1 ? body : { ...body, max_tokens: Math.min(maxTokens * 2, 12000) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`模型网关 HTTP ${res.status}: ${text.slice(0, 240)}`);
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`模型网关返回的不是 JSON：${text.slice(0, 200)}`);
      }
      const msg = data.choices?.[0]?.message;
      const content = (msg?.content || "").trim();
      if (content) return { content, ms: Date.now() - t0, usage: data.usage || null, attempt };
      lastErr = new Error(
        `模型没给正文（finish=${data.choices?.[0]?.finish_reason}，thinking ${(msg?.reasoning || "").length} 字）`
      );
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("模型调用失败");
}

/* ---------------- 自检 ---------------- */

if (process.argv[1] && process.argv[1].endsWith("llm.mjs") && process.argv.includes("--selftest")) {
  try {
    console.log("网关:", GATEWAY);
    console.log("模型:", MODEL);
    console.log("凭证:", loadKey().slice(0, 6) + "…（长度 " + loadKey().length + "）");
    const r = await chat([{ role: "user", content: "只回复两个字：可以" }], { maxTokens: 1200 });
    console.log("返回:", JSON.stringify(r.content.slice(0, 40)), r.ms + "ms", "attempt=" + r.attempt);
    console.log("自检通过");
  } catch (e) {
    console.error("自检失败:", e.message);
    process.exit(1);
  }
}
