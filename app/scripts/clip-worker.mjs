/**
 * 剪贴板即时 worker：本地替代 DeepWorks 的 30 分钟定时任务。
 *
 * 链路：
 *   clipd.ps1 每 400ms 把剪贴板写进 data/queue.jsonl
 *     → 本 worker 每 600ms 把队列文件整体取走（rename，避免和追加打架）
 *     → 逐条 POST 到本机面板 /api/task（面板用 understand + tasks save）
 *     → 成功的条目归档，失败的写 clip-failed.jsonl
 *
 * 不直接调模型、不直接写库：解析/去重/核对项/自定义提醒都复用面板已有的保存逻辑，
 * 避免出现“worker 建的任务和面板建的任务不一样”。
 *
 * 只在面板进程里启动；面板退出，worker 就停，不会留后台孤儿。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { findWorkspace } from "../workspace.mjs";
import { classifyClipboard } from "./task-intent.mjs";

const WORKSPACE = findWorkspace();
const DATA = join(WORKSPACE, "ddl-guard", "data");
const QUEUE = join(DATA, "queue.jsonl");
const ARCHIVE = join(DATA, "archive");
const FAILED = join(DATA, "clip-failed.jsonl");
const SKIPPED = join(DATA, "clip-skipped.jsonl");
const LOG = join(DATA, "clip-worker.log");

let timer = null;
let busy = false;

function log(msg) {
  const line = `[${new Date().toLocaleString("zh-CN", { hour12: false })}] ${msg}\n`;
  try {
    appendFileSync(LOG, line, "utf8");
  } catch {}
  process.stdout.write(line);
}

function parseLines(raw) {
  const out = [];
  for (const line of String(raw || "").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const it = JSON.parse(line);
      if (it && typeof it.text === "string" && it.text.trim()) out.push(it);
    } catch {}
  }
  return out;
}

async function postOne(it, port) {
  const r = await fetch(`http://127.0.0.1:${port}/api/task`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      say: it.text,
      source_app: it.src_app || "剪贴板",
      source_window: it.src_window || null,
      clipboard: true,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await r.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {}
  // 409 = 库里已有同一条（去重命中），也算处理成功，不能一直重试
  return { ok: r.ok || r.status === 409, status: r.status, body, text };
}

async function tick(port) {
  if (busy || !existsSync(QUEUE)) return;
  busy = true;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const processing = join(DATA, `queue-processing-${stamp}.jsonl`);
  try {
    // rename 是「取走」：clipd 下一次追加会自动新建 queue.jsonl，不会丢行
    renameSync(QUEUE, processing);
  } catch {
    busy = false;
    return; // 捕获器正在写，下一轮再试
  }

  let items = [];
  try {
    items = parseLines(readFileSync(processing, "utf8"));
  } catch (e) {
    log(`读队列失败：${e.message}`);
  }

  let ok = 0;
  const failed = [];
  const skipped = [];
  for (const it of items) {
    const verdict = classifyClipboard(it.text, { srcApp: it.src_app, srcWindow: it.src_window });
    if (!verdict.ok) {
      skipped.push({ ...it, reason: verdict.reason });
      log(`跳过非任务（${verdict.reason}）：${String(it.text).replace(/\s+/g, " ").slice(0, 32)}`);
      continue;
    }
    try {
      const r = await postOne(it, port);
      if (r.body && r.body.skipped) {
        // 面板二道过滤（同一份规则），也算跳过
        skipped.push({ ...it, reason: r.body.reason || "panel_skipped" });
        log(`跳过非任务（${r.body.reason || "panel"}）：${String(it.text).replace(/\s+/g, " ").slice(0, 32)}`);
        continue;
      }
      if (r.ok) {
        ok++;
        log(`已生成：${String(it.text).replace(/\s+/g, " ").slice(0, 40)}`);
      } else {
        failed.push(it);
        log(`生成失败 HTTP ${r.status}：${String(r.body.message || r.text).slice(0, 120)}`);
      }
    } catch (e) {
      failed.push(it);
      log(`生成异常：${String(e.message).slice(0, 120)}`);
    }
  }

  try {
    mkdirSync(ARCHIVE, { recursive: true });
    renameSync(processing, join(ARCHIVE, `queue-${stamp}.jsonl`));
  } catch {}
  if (failed.length) {
    try {
      appendFileSync(FAILED, failed.map((x) => JSON.stringify(x)).join("\n") + "\n", "utf8");
    } catch {}
  }
  if (skipped.length) {
    try {
      appendFileSync(SKIPPED, skipped.map((x) => JSON.stringify(x)).join("\n") + "\n", "utf8");
    } catch {}
  }
  if (items.length) log(`本轮 ${items.length} 条：成功 ${ok}，跳过 ${skipped.length}，失败 ${failed.length}`);
  busy = false;
}

/**
 * 启动即时处理。port 是当前面板实际监听端口。
 * 重复调用是幂等的，不会开多个 timer。
 */
export function startClipWorker({ port = 47823, intervalMs = 600 } = {}) {
  if (timer) return;
  log(`即时剪贴板 worker 已启动（端口 ${port}，每 ${intervalMs}ms 看一次队列）`);
  timer = setInterval(() => {
    tick(port).catch((e) => log(`worker 异常：${String(e.message).slice(0, 160)}`));
  }, intervalMs);
  timer.unref();
  tick(port).catch(() => {});
}
