#!/usr/bin/env node
/**
 * 统一模型出口（唯一允许调模型的地方）
 *
 * 走的是 DeepWorks 自带的模型网关（DeepFoundry / tokenhub），
 * 凭证直接读 DeepWorks 运行时写下的 provider 配置：
 *    %APPDATA%/com.deepexi.deepworks/deepworks-engine-data/config/opencode/deepworks-runtime/dth-auth.json
 *
 * 这样做的原因：
 *   - 不往仓库里塞任何密钥
 *   - 用的就是平台给的模型和平台积分，不是另开一个账号
 *
 * 用法：
 *   import { chat } from "./llm.mjs";
 *   const text = await chat([{ role: "user", content: "..." }]);
 *
 * 自检：
 *   node llm.mjs --selftest
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
