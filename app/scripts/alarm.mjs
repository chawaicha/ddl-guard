#!/usr/bin/env node
/**
 * alarm.mjs —— 到点叫醒（常驻调度）
 *
 * 为什么需要它：提醒原来靠 automation 每 30 分钟查一次表，导致
 *   1) 17:15 截止的任务，14:15 的节点只能等到 14:30 才被发现（永远偏 15 分钟）
 *   2) 「延后 15 分钟」实际要 15~45 分钟才回来
 * 它做的事只有一件：每分钟跑一次 `tasks.mjs due`，有到点的就开窗。
 * 不做任何判断，不调模型 —— 纯粹是闹钟。
 *
 * 用法：
 *   node alarm.mjs            常驻运行（前台，Ctrl+C 停）
 *   node alarm.mjs --detach   转到后台运行、命令立刻返回（脚本/自动化里必须用这个）
 *   node alarm.mjs --dry      只检查、打印，不弹窗也不标记已发（用于验证）
 *   node alarm.mjs status     看是否在跑
 *   node alarm.mjs stop       停掉
 */
import { spawn, execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, unlinkSync, appendFileSync, mkdirSync, statSync, renameSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = findWorkspace();
const DATA = join(ROOT, "ddl-guard", "data");
const PIDFILE = join(DATA, "alarm.pid");
const LOGFILE = join(DATA, "alarm.log");
const STOP_FILE = join(DATA, "remind-stop");
const TASKS = join(HERE, "tasks.mjs");
const REMIND = join(HERE, "remind.mjs");
const TICK_MS = 60_000;
const LOG_MAX = 256 * 1024;
// 安全模式：只跑进程、不做到点检查，绝不弹任何提醒（用于调试/用户明确要求）
const NO_POPUP = process.env.DDLG_NO_POPUP === "1";
let stopLogged = false;

const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const DETACH = args.includes("--detach");
const CMD = args.find((a) => !a.startsWith("--")) || "run";

mkdirSync(DATA, { recursive: true });

function log(msg) {
  const line = `[${new Date().toLocaleString("zh-CN", { hour12: false })}] ${msg}\n`;
  process.stdout.write(line);
  try {
    if (existsSync(LOGFILE) && statSync(LOGFILE).size > LOG_MAX) {
      renameSync(LOGFILE, LOGFILE.replace(/\.log$/, ".1.log"));
    }
    appendFileSync(LOGFILE, line, "utf8");
  } catch {}
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPid() {
  try {
    const n = Number(readFileSync(PIDFILE, "utf8").trim());
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/* ---------------- 子命令 ---------------- */

if (CMD === "status") {
  const pid = readPid();
  if (pid && alive(pid)) console.log(`alarm 运行中（pid ${pid}）`);
  else console.log("alarm 没在运行");
  process.exit(0);
}

if (CMD === "stop") {
  const pid = readPid();
  if (pid && alive(pid)) {
    process.kill(pid);
    console.log(`已停止 alarm（pid ${pid}）`);
  } else {
    console.log("alarm 本来就没在运行");
  }
  try { unlinkSync(PIDFILE); } catch {}
  process.exit(0);
}

/* ---------------- 后台启动 ---------------- */

// 常驻进程被脚本/自动化前台调用时，那个调用会一直等它退出 —— 看起来就是
// 「任务卡住了」。--detach 让自己立刻脱离：父进程打印 pid 后退出，真正的
// 调度进程留在后台继续跑。
if (DETACH) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), ...args.filter((a) => a !== "--detach")],
    { detached: true, stdio: "ignore", windowsHide: true }
  );
  child.on("error", (e) => {
    console.error("后台启动失败：", e.message);
    process.exit(1);
  });
  child.unref();
  console.log(`alarm 已转到后台（pid ${child.pid}），这个窗口可以关了`);
  process.exit(0);
}

/* ---------------- 单实例 ---------------- */

const running = readPid();
if (running && alive(running) && running !== process.pid) {
  console.log(`alarm 已经在跑了（pid ${running}），不重复启动`);
  process.exit(0);
}
writeFileSync(PIDFILE, String(process.pid), "utf8");

process.on("exit", () => {
  try {
    if (readPid() === process.pid) unlinkSync(PIDFILE);
  } catch {}
});
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));

/* ---------------- 主循环 ---------------- */

const QFILE = join(DATA, "alarm-q.json");
const NOTIFY = join(HERE, "notify.mjs");
const NOTIFY_MS = 5 * 60 * 1000;
let lastNotifyAt = 0;
let busy = false;

/** 每 5 分钟看一眼：有没有过了承诺时间还没完成、需要通知监督人的 */
function runNotify() {
  if (DRY) return;
  if (Date.now() - lastNotifyAt < NOTIFY_MS) return;
  lastNotifyAt = Date.now();
  execFile(
    process.execPath,
    [NOTIFY, "check"],
    { cwd: ROOT, timeout: 150_000, windowsHide: true },
    (err, stdout) => {
      if (err) {
        log(`通知检查失败：${String(err.message).split("\n")[0].slice(0, 160)}`);
        return;
      }
      const s = String(stdout || "").trim();
      if (!s) return;
      if (/"sent":\s*0/.test(s) && !s.includes("no-smtp-config")) return;
      log(`通知：${s.slice(-220)}`);
    }
  );
}

function cleanupOldQueues() {
  // 每次弹窗用的队列文件留一会儿便于排查，超过 6 小时的清掉
  try {
    const cutoff = Date.now() - 6 * 3600e3;
    for (const f of readdirSync(DATA)) {
      if (!/^alarm-q-\d+\.json$/.test(f)) continue;
      const p = join(DATA, f);
      try {
        if (statSync(p).mtimeMs < cutoff) unlinkSync(p);
      } catch {}
    }
  } catch {}
}

/* ---------------- 今日新增汇总 ---------------- */

const DIGEST = join(DATA, "alarm-digest.json");
let digestBusy = false;

/**
 * 每天 22:00 弹一次「今日新增任务汇总」。
 * 具体该不该弹、统计哪一天，全在 tasks.mjs digest 里算（含次日开机补弹）；
 * 这里只负责「拿结果、起窗口」。
 */
function tickDigest() {
  if (DRY || digestBusy) return;
  digestBusy = true;
  execFile(
    process.execPath,
    [TASKS, "digest", "--json", "--out", DIGEST],
    { cwd: ROOT, timeout: 120_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    (err, stdout, stderr) => {
      digestBusy = false;
      if (err) {
        log(`汇总检查失败：${String(stderr || err.message).split("\n")[0].slice(0, 200)}`);
        return;
      }
      let items = [];
      try {
        items = JSON.parse(readFileSync(DIGEST, "utf8"));
      } catch {
        return;
      }
      if (!Array.isArray(items) || items.length === 0) return;

      log(`今日新增汇总：${(items[0].items || []).length} 条`);
      const child = spawn(process.execPath, [REMIND, "--queue", DIGEST], {
        cwd: ROOT,
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", (e) => log(`起汇总窗口失败：${e.message}`));
      child.unref();
    }
  );
}

function tick() {
  if (NO_POPUP) return; // 安全模式：不检查、不弹窗
  if (existsSync(STOP_FILE)) {
    if (!stopLogged) {
      log("检测到 remind-stop，巡检暂停；删掉这个文件就恢复");
      stopLogged = true;
    }
    return;
  }
  stopLogged = false;
  // 通知/汇总只是附加动作：任何一步起子进程失败（权限、杀软、沙箱）都不能把巡检本体带崩
  try { runNotify(); } catch (e) { log(`通知检查异常：${String(e.message).slice(0, 160)}`); }
  try { tickDigest(); } catch (e) { log(`汇总检查异常：${String(e.message).slice(0, 160)}`); }
  if (busy) return;
  busy = true;
  const out = QFILE;
  const dueArgs = [TASKS, "due", "--json", "--out", out];
  if (DRY) dueArgs.splice(2, 0, "--dry");

  try {
    execFile(
      process.execPath,
      dueArgs,
      { cwd: ROOT, timeout: 180_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        busy = false;
        if (err) {
          log(`检查失败：${String(stderr || err.message).split("\n")[0].slice(0, 200)}`);
          return;
        }
        let hits = [];
        try {
          hits = JSON.parse(readFileSync(out, "utf8"));
        } catch {
          return; // 空文件 / 没写出来，本轮跳过
        }
        if (!Array.isArray(hits) || hits.length === 0) return;

        const titles = hits.map((h) => h.title).filter(Boolean);
        log(`到点 ${hits.length} 条：${titles.join(" / ")}`);

        if (DRY) return;

        // 起一个完全独立的弹窗进程：父进程退出后它继续活着
        try {
          const child = spawn(process.execPath, [REMIND, "--queue", out], {
            cwd: ROOT,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          });
          child.on("error", (e) => log(`起弹窗失败：${e.message}`));
          child.unref();
        } catch (e) {
          log(`起弹窗异常：${String(e.message).slice(0, 160)}`);
        }
        cleanupOldQueues();
      }
    );
  } catch (e) {
    busy = false;
    log(`巡检启动异常：${String(e.message).slice(0, 160)}`);
  }
}

// 对齐到整分钟再开始，避免每轮都偏几秒累积
const wait = TICK_MS - (Date.now() % TICK_MS);
log(
  `alarm 启动（pid ${process.pid}，每 ${TICK_MS / 1000} 秒检查一次${DRY ? "，--dry 不弹窗" : ""}）`
);
setTimeout(() => {
  tick();
  setInterval(tick, TICK_MS);
}, wait);
