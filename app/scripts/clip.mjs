#!/usr/bin/env node
/**
 * 剪贴板队列：常驻捕获器的启停 + 队列消费
 *
 * 分工：
 *   clipd.ps1  每 400ms 抄一次剪贴板 → queue.jsonl（0 积分）
 *   clip.mjs   给 Agent 取货（drain）或做运维（ensure/status/stop）
 *
 * 用法：
 *   node clip.mjs ensure          # 没跑就拉起来（automation 每轮都调，相当于自愈）
 *   node clip.mjs drain --json    # 取走所有待解析文本，并把队列归档
 *   node clip.mjs check           # 只看不取
 *   node clip.mjs status          # 捕获器活着吗 + 队列里几条
 *   node clip.mjs stop
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const DATA = join(WORKSPACE, "ddl-guard", "data");
const QUEUE = join(DATA, "queue.jsonl");
const PIDFILE = join(DATA, "clipd.pid");
const ARCHIVE = join(DATA, "archive");
const PS1 = join(HERE, "clipd.ps1");
const VBS = join(HERE, "clipd.vbs");
const SETTINGS = join(DATA, "settings.json");

const DEFAULTS = { capture: true, intervalMinutes: 30, lastProcessedAt: null };

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const argOf = (f) => {
  const i = argv.indexOf(f);
  return i === -1 ? null : argv[i + 1] || null;
};
const cmd = argv.find((a) => !a.startsWith("--")) || "status";
const MAX_AGE_H = Number(argOf("--max-age-hours") || 12);
const INTERVAL_MS = Number(argOf("--interval") || 400);

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function readSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(SETTINGS, "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

function writeSettings(s) {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(SETTINGS, JSON.stringify(s, null, 2), "utf8");
}

function readPid() {
  try {
    const n = Number(readFileSync(PIDFILE, "utf8").trim());
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ensure(quiet = false) {
  const settings = readSettings();
  if (settings.capture === false) {
    if (!quiet) console.log("监听已被用户暂停，不启动捕获器。");
    return 0;
  }
  const pid = readPid();
  if (pid && alive(pid)) {
    if (!quiet) console.log(`捕获器已在运行（pid ${pid}）`);
    return pid;
  }
  mkdirSync(DATA, { recursive: true });
  // 用 wscript 做隐藏启动器：零闪窗，且不受 CREATE_NO_WINDOW 影响
  const child = spawn("wscript.exe", ["//nologo", VBS, PS1, String(INTERVAL_MS)], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();

  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const p = readPid();
    if (p && alive(p)) {
      if (!quiet) console.log(`捕获器已启动（pid ${p}）`);
      return p;
    }
    sleep(120);
  }
  if (!quiet) console.error("捕获器启动失败：10 秒内没有写出 pid 文件");
  return 0;
}

function parseLines(raw) {
  const now = Date.now();
  const kept = [];
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let it;
    try {
      it = JSON.parse(line);
    } catch {
      continue;
    }
    if (!it || typeof it.text !== "string" || !it.text.trim()) continue;
    const t = Date.parse(it.ts);
    if (Number.isFinite(t) && now - t > MAX_AGE_H * 3600e3) continue;
    // 来源字段必须原样带出去：下游要靠它显示「这条从哪抄来的」
    kept.push({
      ts: it.ts,
      sha: it.sha,
      via: it.via || "clipboard",
      text: it.text,
      src_app: it.src_app || it.source_app || null,
      src_window: it.src_window || it.source_window || null,
    });
  }
  // 同一段文字被复制多次，只留最新一条
  const seen = new Set();
  const deduped = [];
  for (let i = kept.length - 1; i >= 0; i--) {
    const k = kept[i].sha || kept[i].text;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(kept[i]);
  }
  return deduped.reverse();
}

function peek() {
  if (!existsSync(QUEUE)) return [];
  try {
    return parseLines(readFileSync(QUEUE, "utf8"));
  } catch {
    return [];
  }
}

function drain() {
  // 频率闸门：automation 固定 30 分钟醒一次，但真正处理由设置决定。
  // 提前 1 分钟放行，避免定时抖动导致连续跳过两轮。
  const settings = readSettings();
  const intervalMs = (Number(settings.intervalMinutes) || 30) * 60e3;
  const last = settings.lastProcessedAt ? Date.parse(settings.lastProcessedAt) : 0;
  const now = Date.now();
  if (last && now - last < intervalMs - 60e3) {
    return { items: [], skipped: true };
  }
  settings.lastProcessedAt = new Date(now).toISOString();
  writeSettings(settings);

  if (!existsSync(QUEUE)) return { items: [], skipped: false };
  mkdirSync(ARCHIVE, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = join(ARCHIVE, `queue-${stamp}.jsonl`);
  try {
    // 先改名再读：避免和捕获器写入打架
    renameSync(QUEUE, target);
  } catch {
    return { items: [], skipped: false };
  }
  try {
    return { items: parseLines(readFileSync(target, "utf8")), skipped: false };
  } catch {
    return { items: [], skipped: false };
  }
}

function stop() {
  const pid = readPid();
  if (pid && alive(pid)) {
    try {
      process.kill(pid);
    } catch {}
    console.log(`已停止（pid ${pid}）`);
  } else {
    console.log("捕获器没在跑");
  }
  // 硬杀不会走 clipd.ps1 的 finally，pid 文件会留个旧值。
  // 万一这个 pid 之后被系统复用，ensure 会以为「已经在跑」而不启动捕获器，
  // 变成一种静默假死（开关显示监听中，实际没人抄）。所以这里主动清掉。
  try {
    unlinkSync(PIDFILE);
  } catch {}
}

switch (cmd) {
  case "ensure": {
    const pid = ensure(has("--quiet"));
    process.exit(pid ? 0 : 1);
    break;
  }
  case "start": {
    ensure();
    break;
  }
  case "stop": {
    stop();
    break;
  }
  case "status": {
    const pid = readPid();
    const running = alive(pid);
    if (has("--json")) {
      console.log(JSON.stringify({ running, pid: running ? pid : null, queued: peek().length }, null, 2));
    } else {
      console.log(running ? `捕获器运行中（pid ${pid}）` : "捕获器没在跑");
      console.log(`队列里 ${peek().length} 条`);
    }
    break;
  }
  case "check": {
    const items = peek();
    const outFile = argOf("--out");
    if (outFile) {
      writeFileSync(resolve(outFile), JSON.stringify(items, null, 2), "utf8");
      console.log(`检查到 ${items.length} 条 → ${outFile}`);
    } else {
      console.log(JSON.stringify(items, null, 2));
    }
    break;
  }
  case "drain": {
    const { items, skipped } = drain();
    const outFile = argOf("--out");
    if (outFile) {
      writeFileSync(resolve(outFile), JSON.stringify(skipped ? [] : items, null, 2), "utf8");
      console.log(skipped ? "还没到设定的巡检间隔，本轮跳过。" : `取走 ${items.length} 条 → ${outFile}`);
    } else {
      console.log(JSON.stringify(skipped ? [] : items, null, 2));
    }
    break;
  }
  case "settings": {
    const st = readSettings();
    const pid = readPid();
    console.log(
      JSON.stringify(
        {
          capture: st.capture !== false,
          intervalMinutes: Number(st.intervalMinutes) || 30,
          lastProcessedAt: st.lastProcessedAt || null,
          running: alive(pid),
          queued: peek().length,
        },
        null,
        2
      )
    );
    break;
  }
  case "set": {
    const key = argv[1];
    const value = argv[2];
    const st = readSettings();

    if (key === "capture") {
      const on = value === "true" || value === "1";
      st.capture = on;
      writeSettings(st);
      if (on) ensure(true);
      else stop();
    } else if (key === "intervalMinutes") {
      st.intervalMinutes = Math.max(5, Number(value) || 30);
      writeSettings(st);
      console.log(`巡检间隔已设为 ${st.intervalMinutes} 分钟`);
    } else {
      console.error(`未知设置：${key}`);
      process.exit(1);
    }
    break;
  }
  default: {
    console.log(
      "用法：node clip.mjs <ensure|start|stop|status|check|drain|settings|set> [--json] [--out 文件] [--interval 400] [--max-age-hours 12]"
    );
    process.exit(1);
  }
}
