#!/usr/bin/env node
/**
 * 赛博蟑螂：把一条任务「贴」到屏幕上，直到用户处理。
 *
 * 职责边界：
 *   - 只负责「展示 + 收集用户的选择」
 *   - 状态变更只走 tasks.mjs snooze：弹窗永远不会把任务标成完成，
 *     「完成」只能由用户在面板上主动勾选
 *   - 不联网、不读其它窗口、不申请任何系统权限
 *
 * 用法：
 *   node remind.mjs --id <taskId> --title "提交高数作业" --due "2026-11-11T15:59:00Z"
 *   node remind.mjs --demo --title "演示任务" --no-open     # 只起服务，不开浏览器
 *   node remind.mjs --selftest                              # 自检，不弹窗
 */

import http from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, appendFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";
import { tmpdir } from "node:os";
import { parseWhen } from "./when.mjs";
import { guardKey, bumpBudget, shouldStop, normalizeBudget, clearBudget, RAPID_MS } from "./remind-guard.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const APP = join(HERE, "..", "assets", "app");
const ASSET = join(APP, "chase.html");
const TOAST = join(APP, "soft.html");
const DIGEST = join(APP, "digest.html");
const TASKS = join(HERE, "tasks.mjs");
// 和 tasks.mjs 共用同一个登记簿：这里写「我正贴着谁」，巡检看到就让路
const SHOWING = join(WORKSPACE, "ddl-guard", "data", "showing.json");
// 弹窗浏览器的 pid：进程被强杀时拿不到任何回调，只能靠这个文件在下次启动时收拾残局
const EDGEPID = join(WORKSPACE, "ddl-guard", "data", "edge.pid");
/* 同一时刻只允许一个弹窗进程：靠 pid 文件互相让路。
   以前只靠 showing.json 挡，挡不住时 alarm 每轮都会 spawn 一个新进程，
   而多开的窗口不会自己消失 —— 这就是「一下弹出来好几个窗口」。 */
const LOCK = join(WORKSPACE, "ddl-guard", "data", "remind.lock");
const BUDGET_FILE = join(WORKSPACE, "ddl-guard", "data", "remind-budget.json");
const STOP_FILE = join(WORKSPACE, "ddl-guard", "data", "remind-stop");
const SHOWING_STALE_MS = 20 * 60e3;
function userStopped() {
  return existsSync(STOP_FILE);
}

function argOf(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

// 队列模式：把一批到点的任务排好，一次只弹一个，处理完自动跳下一条
const queueArg = argOf("--queue");
let queue = [];
if (queueArg && existsSync(queueArg)) {
  try {
    const parsed = JSON.parse(readFileSync(queueArg, "utf8"));
    if (Array.isArray(parsed)) queue = parsed.filter((x) => x && x.id);
  } catch (e) {
    console.error(`队列文件读不了：${e.message}`);
  }
}
let qi = 0;

const state = {
  id: queue[0]?.id || argOf("--id"),
  title: queue[0]?.title || argOf("--title") || "一条你还没做的事",
  dueAt: queue[0]?.due_at || queue[0]?.due || argOf("--due"),
  snoozeCount: Number(queue[0]?.snooze_count || 0),
  // 最后一小时那条不可延后的提醒
  final: Boolean(queue[0]?.final),
  mode: queue[0]?.mode === "chase" ? "chase" : "soft",
  demo: process.argv.includes("--demo"),
};

// 队列里的 title 可能已经写成「大任务·小任务」；内部统一拆开存，展示时再拼
function stripParent(title, parentTitle) {
  const t = String(title || "");
  return parentTitle && t.startsWith(parentTitle + "·") ? t.slice(parentTitle.length + 1) : t;
}

function loadCurrent() {
  const it = queue[qi];
  if (!it) return;
  state.id = it.id;
  state.parentTitle = it.parent_title || null;
  state.title = stripParent(it.title || state.title, state.parentTitle);
  state.dueAt = it.due_at || it.due || null;
  state.snoozeCount = Number(it.snooze_count || 0);
  state.final = Boolean(it.final);
  state.mode = it.mode === "chase" ? "chase" : "soft";
  // 用户自己定的一条提醒：把他写的备注原样带到弹窗上，别让蟑螂显得无缘无故
  state.note = it.label_kind === "custom" ? it.label || null : null;
  // 追杀组：15 分钟内到点的多条任务并成一组，只出一道题、一次放行
  state.groupItems = Array.isArray(it.group_items) && it.group_items.length ? it.group_items : null;
  syncMeta();
}

// 弹窗可能不是从队列起的（--id 直接开），这时队列里没有 snooze_count / due_at，
// 必须回库里读一次：额度算不准会漏锁，due_at 算不准会少拦住「最后 30 分钟」。
function syncMeta() {
  if (!state.id || state.demo) return;
  const r = spawnSync(process.execPath, [TASKS, "meta", state.id], { encoding: "utf8", windowsHide: true });
  try {
    const j = JSON.parse((r.stdout || "").trim().replace(/^\uFEFF/, ""));
    state.snoozeCount = Number(j.snooze_count || 0);
    if (j.due_at) state.dueAt = j.due_at;
    if (j.parent_title) {
      state.parentTitle = j.parent_title;
      state.title = stripParent(state.title, j.parent_title);
    }
  } catch (e) {
    /* 读不到就按原值处理，别因为元数据失败把弹窗卡死 */
  }
}

// 弹窗标题：子任务永远写成「大任务·小任务」，一眼知道这事归在哪件大事下面
function displayTitle() {
  const t = String(state.title || "");
  if (!state.parentTitle) return t;
  return t.startsWith(state.parentTitle + "·") ? t : `${state.parentTitle}·${t}`;
}

function minutesLeft() {
  const due = Date.parse(state.dueAt || "");
  if (!Number.isFinite(due)) return null;
  return (due - Date.now()) / 60e3;
}

// 两种锁死：延后次数用光，或者已经进入 DDL 前 30 分钟
function lockReason() {
  if (state.snoozeCount >= MAX_SNOOZE) return "count";
  const left = minutesLeft();
  if (left !== null && left <= LOCK_BEFORE_MINUTES) return "deadline";
  return null;
}

// 延后一次滑 15 分钟：只能在当前节点区间内小幅挪动，绝不越过下一个客观节点（由 tasks.mjs 夹住）
const minutes = Number(argOf("--snooze-minutes") || 15);
// 延后最多两次；第三次连按钮都不给
const MAX_SNOOZE = 2;
// 距 DDL 不足这个数，延后彻底消失（不管之前延过几次）
const LOCK_BEFORE_MINUTES = 30;
const LOCKED_MSG = "🚨不许拖延！赶紧滚去干活！";
const LOCKED_CLOSE_MSG = "🚨不到 30 分钟就截止了，赶紧交！";
const timeoutMs = Number(argOf("--timeout") || 15 * 60 * 1000);
const selftest = process.argv.includes("--selftest");
const noOpen = process.argv.includes("--no-open") || selftest || process.env.DDLG_NO_POPUP === "1";
// 三种形态：温和小卡 / 全屏追杀 / 每日新增汇总。alarm 侧保证温和排在追杀前面。
const firstQ = queue[0] || {};
const STAGE = firstQ.type === "digest" ? "digest" : firstQ.mode === "chase" ? "chase" : "soft";
// 这一轮只处理同一种形态：温和先全部处理完，再接力去弹追杀
const pendingChase = STAGE === "soft" ? queue.filter((q) => q.mode === "chase") : [];
if (STAGE === "soft") queue = queue.filter((q) => q.mode !== "chase");
const HTML = readFileSync(STAGE === "chase" ? ASSET : STAGE === "digest" ? DIGEST : TOAST, "utf8");

let browser = null;
let currentProfile = null;
let server = null;
let closing = false;
// 用户已经在弹窗里处理完（知道了 / 延后 / 答对了）：接下来 window.close 是正常的，
// 不能再被 exit 处理器当成「被强行关掉」重开一遍 —— 那正是关窗后闪一下又回来的原因。
let actionDone = false;
// 页面每 1.5 秒打一次 /ping。用它判断窗口是不是真的没了：
// msedge 的启动器进程退出 ≠ 窗口关闭，靠进程反查在部分机器上还会被拒绝访问。
let lastPagePing = 0;
// Alt+F4 / 任务管理器关窗都拦不住，那就关了再开：只要任务没处理完，窗口就一直在
let pageUrl = null;
/** 最后一小时弹窗在「截止之后再挂多久」——超过就撤，不再永远挂着 */
const FINAL_GRACE_MS = 10 * 60e3;
let reopenCount = 0;
let reopenTimer = null;
let fastExits = 0;
let lastOpenAt = 0;

/* ---------------- 计算题门禁 ---------------- */
// 拖延是要付利息的：第 1 次延后算一位数，第 2 次两位数；
// 额度用光后想关窗，得先算出一道三位数。题目由服务端出、服务端判，
// 这样就算有人打开控制台直接 POST /action，也绕不过去。
const CHALLENGE_TTL_MS = 5 * 60e3;
const challenges = new Map(); // id -> { answer, taskId, forType, exp }

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// digits 决定「主操作数」有几位；乘除的另一个数固定 1 位，
// 否则两位数乘两位数、三位数除三位数会变成罚站，不是提醒。
function makeQuestion(digits) {
  const lo = digits === 1 ? 2 : 10 ** (digits - 1);
  const hi = 10 ** digits - 1;
  const op = ["+", "-", "×", "÷"][randInt(0, 3)];
  let a, b, answer;

  if (op === "+") {
    a = randInt(lo, hi);
    b = randInt(lo, hi);
    answer = a + b;
  } else if (op === "-") {
    a = randInt(lo, hi);
    b = randInt(lo, hi);
    if (a < b) [a, b] = [b, a];
    if (a === b) { if (a < hi) a += 1; else b -= 1; }
    answer = a - b;
  } else if (op === "×") {
    a = randInt(lo, hi);
    b = randInt(2, 9);
    answer = a * b;
  } else {
    // 整除题：先挑一个能除尽的 1 位除数，再在 lo..hi 里取商，
    // 这样三位数除法也有解（原来只从 2×2..9×9 里找，三位数直接空集）
    const ds = [];
    for (let d = 2; d <= 9; d++) {
      if (Math.floor(hi / d) >= Math.max(2, Math.ceil(lo / d))) ds.push(d);
    }
    const d = ds[randInt(0, ds.length - 1)];
    const q = randInt(Math.max(2, Math.ceil(lo / d)), Math.floor(hi / d));
    a = d * q; b = d; answer = q;
  }
  return { text: `${a} ${op} ${b} = ?`, answer };
}

function issueChallenge(forType) {
  // 延后题按「已经延过几次」升级；关门题固定三位数
  const digits = forType === "ack" ? 3 : Math.min(2, Number(state.snoozeCount || 0) + 1);
  const { text, answer } = makeQuestion(digits);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  if (challenges.size > 200) {
    const now = Date.now();
    for (const [k, v] of challenges) if (v.exp < now) challenges.delete(k);
  }
  challenges.set(id, { answer, taskId: state.id, forType, exp: Date.now() + CHALLENGE_TTL_MS });
  // --demo 时把答案一并给自检/演示脚本，正常弹窗页面拿不到
  return { id, text, digits, ...(state.demo ? { answer } : {}) };
}

// 一次性：答完就作废，防止同一道题反复提交试答案
function checkChallenge(proof, forType) {
  const id = String(proof?.challengeId || "");
  const c = challenges.get(id);
  if (!c) return false;
  if (Date.now() > c.exp) {
    challenges.delete(id);
    return false;
  }
  if (c.forType !== forType || c.taskId !== state.id) return false;
  challenges.delete(id);
  return Number(proof?.answer) === c.answer;
}

/* ---------------- 动作 ---------------- */

function runTasks(args) {
  try {
    const r = spawnSync(process.execPath, [TASKS, ...args], { encoding: "utf8", windowsHide: true });
    const out = (r.stdout || "").trim();
    if (r.status !== 0) {
      console.error(`[tasks] ${(r.stderr || out).trim()}`);
      return { ok: false, message: (r.stderr || "").trim().slice(0, 200) };
    }
    return { ok: true, message: out };
  } catch (e) {
    console.error(`[tasks] ${e.message}`);
    return { ok: false, message: e.message };
  }
}

/* ---------------- 重开预算：防止窗口闪退时无限重开 ---------------- */

function readBudgets() {
  try {
    const j = JSON.parse(readFileSync(BUDGET_FILE, "utf8").replace(/^\uFEFF/, ""));
    return j && typeof j === "object" && !Array.isArray(j) ? j : {};
  } catch {
    return {};
  }
}
function writeBudgets(b) {
  try {
    mkdirSync(dirname(BUDGET_FILE), { recursive: true });
    writeFileSync(BUDGET_FILE, JSON.stringify(b, null, 2), "utf8");
  } catch {}
}
function budgetBlocked() {
  const key = guardKey(state);
  return shouldStop(normalizeBudget(readBudgets()[key], Date.now()));
}
function clearGuard() {
  const key = guardKey(state);
  const b = readBudgets();
  clearBudget(b, key);
  writeBudgets(b);
}
function disarmChase() {
  if (state.demo || !state.id) return;
  const ids = state.groupItems && state.groupItems.length ? state.groupItems.map((x) => x.id) : [state.id];
  for (const id of ids) runTasks(["promise", id]);
}
function stopByGuard(reason) {
  console.error(`[guard] ${reason}`);
  // 追杀页反复闪退：标成已处理，避免 alarm 每分钟再拉一个新的进程
  if (state.mode === "chase") disarmChase();
  shutdown(0);
}

const CLOSED_STATUS = ["done", "dropped"];

/** 任务是不是已经在面板被处理掉了（完成 / 放弃 / 干脆删了） */
function taskClosed() {
  if (state.demo || !state.id) return false;
  const r = runTasks(["status", state.id]);
  if (!r.ok) return false;
  try {
    const j = JSON.parse(r.message || "{}");
    return !j.status || CLOSED_STATUS.includes(j.status);
  } catch {
    return false;
  }
}

function doAction(type, proof = {}) {
  // 每日新增汇总：没有任何写库动作，关掉窗口就是全部
  if (STAGE === "digest") {
    setTimeout(() => shutdown(0), 150);
    return { ok: true, closed: true, message: "好，今天的都在这了。" };
  }
  if (!state.id && !state.demo) return { ok: false, message: "没有任务 id，无法写库" };
  // 动作前也同步一次：弹窗开着的时候用户可能在面板上又拖了一次
  syncMeta();
  // 弹窗里没有任何「直接完成」的动作：把任务划进「已完成」只能在面板勾。
  if (type === "done") return { ok: false, message: "完成要回面板点「完成」才算数。" };

  // ---- 追杀页：只有「现在就去做」，而且必须先算对三位数 ----
  if (state.mode === "chase") {
    if (type !== "ack") {
      return { ok: false, locked: true, lockReason: "chase", message: "这次没有别的选项。" };
    }
    if (!checkChallenge(proof, "ack")) {
      return { ok: false, gate: "challenge", provide: "ack", message: "先把题算对，再谈别的。" };
    }
    if (state.demo) return { ok: true, closed: true, message: "（演示模式，未写库）chase" };
    // 一组追杀只答一次题，答完组内所有任务一起放行
    const ids = state.groupItems && state.groupItems.length ? state.groupItems.map((x) => x.id) : [state.id];
    for (const id of ids) {
      const r = runTasks(["promise", id]);
      if (!r.ok) return r;
    }
    return { ok: true, closed: true, message: ids.length > 1 ? `行，${ids.length} 件都去吧。` : "行，去吧。" };
  }

  // ---- 温和期：知道了 / 指定时刻 / 15 分钟后 ----
  if (state.demo) return { ok: true, message: `（演示模式，未写库）${type}` };
  if (type === "ack") return { ok: true, closed: true, message: "好，这条我知道了。" };

  const atRaw = proof && (proof.at || proof.time || null);
  const mode = proof && proof.mode === "manual" ? "manual" : "preset";
  const args = ["snooze", state.id];
  if (atRaw) args.push("--at", String(atRaw), "--mode", mode);
  else args.push("--minutes", String(minutes));
  const r = runTasks(args);
  if (!r.ok) return r;
  return { ok: true, snoozed: true, message: atRaw ? "好，到点我再叫你。" : "好，15 分钟后见。" };
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw));
  });
}

function json(res, obj, code = 200) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

/* ---------------- 浏览器 ---------------- */

function findEdge() {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean);
  for (const root of roots) {
    const p = join(root, "Microsoft", "Edge", "Application", "msedge.exe");
    if (existsSync(p)) return p;
  }
  return null;
}

/** 温和这一轮处理完、后面还排着追杀：把队列交给一个新进程，全屏那套接上 */
function handoffToChase(items) {
  try {
    const f = join(tmpdir(), `ddl-chase-${Date.now()}.json`);
    writeFileSync(f, JSON.stringify(items), "utf8");
    spawn(process.execPath, [fileURLToPath(import.meta.url), "--queue", f], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();
  } catch (e) {
    console.error("接力去弹追杀失败：", e.message);
  }
}

// 上一轮弹窗如果是被 taskkill 掉的，msedge 会留在屏幕上——kiosk 窗口没法
// 最小化，也没有任何回调能通知它关掉。这里按 pid 文件收拾残局，免得越堆越多。
function lockPid() {
  try {
    return Number(readFileSync(LOCK, "utf8").trim()) || 0;
  } catch {
    return 0;
  }
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function writeLock() {
  try {
    mkdirSync(dirname(LOCK), { recursive: true });
    writeFileSync(LOCK, String(process.pid), "utf8");
  } catch {}
}
function clearLock() {
  try {
    if (lockPid() === process.pid) unlinkSync(LOCK);
  } catch {}
}
/* 新一轮接管：屏幕上已有一扇窗、且显示的就是我这批任务 → 不再开窗；
   否则送走旧进程、关掉旧窗口，由我来开。保证任何时刻只有一扇。 */
function takeOver() {
  const prev = lockPid();
  if (prev && prev !== process.pid && pidAlive(prev)) {
    const mine = new Set((state.items || []).map((x) => String(x.id)));
    const shown = new Set(readShowingFile().map((x) => String(x.id)));
    const covered = mine.size > 0 && [...mine].every((id) => shown.has(id));
    if (covered) {
      console.error("[one] 屏幕上已经在显示这批任务，本轮不再开窗");
      try { process.exit(0); } catch {}
      return;
    }
    try { process.kill(prev, "SIGTERM"); } catch {}
    console.error(`[one] 接管上一轮弹窗（pid ${prev}）`);
  }
  writeLock();
}

function killStaleBrowser() {
  killProfileBrowsers(); // 同一个 profile 下 pid 杀不到窗口，先按实例清
  let pid = 0;
  try {
    pid = Number(readFileSync(EDGEPID, "utf8").trim());
  } catch {
    return;
  }
  if (!(pid > 0)) return;
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch {}
  if (alive) {
    try {
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      console.error(`[force] 清掉了上一轮没退干净的弹窗（pid ${pid}）`);
    } catch {}
  }
  try {
    unlinkSync(EDGEPID);
  } catch {}
}

/** 主屏的工作区（扣掉任务栏），用来把窗口贴在右下角 */
let _wa = null;
function workArea() {
  if (_wa) return _wa;
  try {
    const r = spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Add-Type -AssemblyName System.Windows.Forms;" +
          "$a=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea;" +
          'Write-Output "$($a.X) $($a.Y) $($a.Width) $($a.Height)"',
      ],
      { encoding: "utf8", timeout: 6000, windowsHide: true }
    );
    const [x, y, w, h] = String(r.stdout || "").trim().split(/\s+/).map(Number);
    if ([x, y, w, h].every(Number.isFinite) && w > 200 && h > 200) _wa = { x, y, w, h };
  } catch {}
  if (!_wa) _wa = { x: 0, y: 0, w: 1920, h: 1040 };
  return _wa;
}

function openBrowser(url) {
  const profile = join(tmpdir(), "ddl-guard", `edge-profile-v3-${process.pid}`);
  currentProfile = profile;
  killStaleBrowser();
  takeOver();
  const edge = findEdge();
  if (!edge) {
    console.log("没找到 Edge。请手动打开：", url);
    return;
  }
  pageUrl = url;
  lastOpenAt = Date.now();
  lastPagePing = Date.now(); // 页面还没加载完时也给一个宽限，别把启动器退出当成闪退
  // 重开也算"还在屏上"：刷新登记时间，免得巡检 20 分钟后当成过期又开一个窗
  markShowing();
  // 固定配置目录：每次都用新目录的话，Edge 会当成"首次启动"，
  // 每次都弹同步 / 引导提示。
  // 放在用户临时目录：%LOCALAPPDATA%\ddl-guard 在部分机器上被管理员进程改过 ACL，
  // Edge 用那个目录会只起后台进程、不显示窗口；临时目录始终可写。
  // 每次提醒进程用独立 profile：Alt+F4 后 Edge 有时会留下一个没有窗口的后台实例，
  // 下一次 --app 被这个实例接走，就只剩后台进程、屏幕上没有窗口。
  // 独立 profile 强制起一个真正的新浏览器实例。
  // DDL_BROWSER_HEADLESS=1 供自动化测试用：不出窗口，但页面和进程行为一致
  const headless = process.env.DDL_BROWSER_HEADLESS === "1";
  // 温和卡片 / 每日汇总：右下角、无地址栏、不占满屏；追杀：全屏 kiosk
  // 尺寸和位置按当前屏幕的工作区算。以前写死 460x430 放在 1400,680：
  // 屏幕小一点窗口就跑到屏幕外，Windows 会把它拽回来甚至最大化 ——
  // 用户看到的就是「温和提醒铺满整个屏幕」。
  // 温和期先给一条通知那么大，用户点开时页面自己 resizeTo 成卡片。
  // 温和提醒也复用追杀那条 kiosk 路线：全屏窗口里只放一张居中的卡片。
  // 普通小窗口在这台机器/会话里拿不到窗口句柄，kiosk 才能稳定显示。
  const wa = workArea();
  const box = STAGE === "digest" ? { w: 420, h: 560 } : { w: 480, h: 240 };
  const kiosk = STAGE === "chase" || STAGE === "soft";
  const winArgs = kiosk
    ? [headless ? "--headless=new" : "--kiosk"]
    : [
        ...(headless ? ["--headless=new"] : []),
        `--window-size=${box.w},${box.h}`,
      ];
  try {
    appendFileSync(
      join(WORKSPACE, "ddl-guard", "data", "remind-debug.log"),
      `[${new Date().toLocaleString("zh-CN", { hour12: false })}] open stage=${STAGE} headless=${headless} args=${[...winArgs, url].join(" ")}\n`,
      "utf8"
    );
  } catch {}
  // 清掉孤儿窗口：showing 里没有在显示的提醒、却还挂着我们的实例，
  // 说明是之前那轮没关干净的（否则每弹一次就多一扇窗）。
  try {
    killProfileBrowsers(); // 接管之后旧窗口必须让路，否则会一扇扇堆起来
  } catch {}

  browser = spawn(
    edge,
    [
      ...winArgs,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-background-mode",
      "--disable-backgrounding-occluded-windows",
      "--disable-features=Translate,msEdgeSync,msEdgeIdentity",
      "--autoplay-policy=no-user-gesture-required",
      url,
    ],
    { stdio: "ignore", windowsHide: true, detached: true }
  );
  try {
    writeFileSync(EDGEPID, String(browser.pid), "utf8");
    appendFileSync(
      join(WORKSPACE, "ddl-guard", "data", "remind-debug.log"),
      `[${new Date().toLocaleString("zh-CN", { hour12: false })}] spawn pid=${browser.pid} edge=${edge}\n`,
      "utf8"
    );
  } catch {}
  browser.on("error", (e) => {
    console.error("启动浏览器失败：", e.message);
    try {
      appendFileSync(
        join(WORKSPACE, "ddl-guard", "data", "remind-debug.log"),
        `[${new Date().toLocaleString("zh-CN", { hour12: false })}] spawn error: ${e.message}\n`,
        "utf8"
      );
    } catch {}
  });
  // Edge 被 Alt+F4 后有时会留在后台进程里，下一次 --kiosk 被它接走，
  // 窗口会开在任务栏/后台而不是前台。启动后把我们的窗口激活一次。
  if (!headless) {
    const activate = () => {
      try {
        const title = STAGE === "chase" ? "追杀时刻" : STAGE === "digest" ? "新增" : "温和提醒";
        spawnSync(
          "powershell",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$w = New-Object -ComObject WScript.Shell; " +
              `Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*${title}*' } | Select-Object -First 1 | ForEach-Object { $w.AppActivate($_.Id) | Out-Null }`,
          ],
          { stdio: "ignore", timeout: 4000, windowsHide: true }
        );
      } catch {}
    };
    setTimeout(activate, 1200).unref();
    setTimeout(activate, 2600).unref();
  }
  browser.on("exit", (code, signal) => {
    browser = null;
    try {
      appendFileSync(
        join(WORKSPACE, "ddl-guard", "data", "remind-debug.log"),
        `[${new Date().toLocaleString("zh-CN", { hour12: false })}] browser exit code=${code} signal=${signal} actionDone=${actionDone}\n`,
        "utf8"
      );
    } catch {}
    // 锁已经不是自己 → 被新一轮接管了，安静退出，别把窗口抢回来
    if (lockPid() && lockPid() !== process.pid) {
      try { unlinkSync(EDGEPID); } catch {}
      shutdown(0);
      return;
    }
    try {
      unlinkSync(EDGEPID);
    } catch {}
    if (closing || selftest || actionDone) return; // 任务办完了自己关的，不再重开

    const handleClosed = () => {
      if (closing || selftest || actionDone) return;
      // 汇总是一次性窗口：关掉就结束，不要像追杀页那样拽回来
      if (STAGE === "digest") {
        shutdown(0);
        return;
      }
      // 用户在面板勾了「完成」/放弃/删了：这条已经不用催了，别再拽回来
      if (taskClosed()) {
        console.error("[force] 任务已处理，不再重开");
        shutdown(0);
        return;
      }
      // 紧急停止：用户放了这个文件就不再重开任何窗口
      if (userStopped()) {
        console.error("[stop] 检测到 remind-stop，停止提醒");
        shutdown(0);
        return;
      }
      // 关窗 ≠ 放行：只要任务没处理完，过一秒就把它拽回来。
      // 但同一任务最多重开 5 次、快速闪退最多 3 次；超过就停，绝不无限循环。
      const quick = Date.now() - lastOpenAt < RAPID_MS;
      const key = guardKey(state);
      const budgets = readBudgets();
      const b = bumpBudget(budgets[key], Date.now(), quick);
      budgets[key] = b;
      writeBudgets(budgets);
      if (shouldStop(b, Date.now())) {
        stopByGuard(`同一任务已重开 ${b.count} 次（快速闪退 ${b.rapid} 次），停止重开`);
        return;
      }
      reopenCount++;
      console.error(`[force] 窗口被强行关闭（第 ${reopenCount} 次），重新打开`);
      clearTimeout(reopenTimer);
      reopenTimer = setTimeout(() => {
        if (closing || actionDone || !pageUrl) return;
        if (userStopped()) {
          console.error("[stop] 检测到 remind-stop，停止重开");
          shutdown(0);
          return;
        }
        openBrowser(pageUrl);
      }, 1200);
    };

    // 关键：`msedge --app=` 有时只是把请求转给已有实例，启动器自己立刻退出；
    // 这时窗口其实已经打开。过去直接当「被强行关掉」重开，用户看到的就是闪一下又回来、
    // 甚至两扇窗叠在一起、尺寸各不一样。等页面心跳确认一次再决定。
    const pageAlive = () => lastPagePing && Date.now() - lastPagePing < 6000;
    setTimeout(() => {
      if (closing || selftest || actionDone) return;
      // 温和 / 汇总：关掉就是关掉，不重开。页面还活着只是 Edge 启动器先退出了，
      // 继续等心跳；心跳断了就收工。只有追杀保留强制重开。
      if (STAGE !== "chase") {
        if (pageAlive()) {
          const watch = setInterval(() => {
            if (closing || selftest || actionDone) { clearInterval(watch); return; }
            if (!pageAlive()) {
              clearInterval(watch);
              shutdown(0);
            }
          }, 2000);
          try { watch.unref(); } catch {}
          return;
        }
        shutdown(0);
        return;
      }
      if (pageAlive()) {
        console.error("[browser] 启动器退出了，但页面还在心跳，不重开");
        const watch = setInterval(() => {
          if (closing || selftest || actionDone) { clearInterval(watch); return; }
          if (!pageAlive()) {
            clearInterval(watch);
            handleClosed();
          }
        }, 2000);
        try { watch.unref(); } catch {}
        return;
      }
      handleClosed();
    }, 1500);
  });
}

/* 同一个 --user-data-dir 下，`msedge --app=` 只是把请求转给已有实例，启动器马上退出，
   所以我们手上的 pid 并不是真正的窗口进程 —— 杀它等于没杀，窗口会一层层堆起来。
   这里按 profile 路径反查并结束整个实例，才能真正关掉。 */
/* 返回当前 profile 下还活着的 msedge 进程；查不到返回 null。
   启动器退出不代表窗口关了，必须按 profile 再确认。 */
function profileBrowserPids() {
  try {
    const r = spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "@(Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | " +
          "Where-Object { $_.CommandLine -like '*ddl-guard*edge-profile*' } | " +
          "Select-Object -ExpandProperty ProcessId) -join ' '",
      ],
      { encoding: "utf8", timeout: 5000, windowsHide: true }
    );
    if (r.error || r.status !== 0) return null;
    return String(r.stdout || "")
      .trim()
      .split(/\s+/)
      .filter((x) => /^\d+$/.test(x));
  } catch {
    return null;
  }
}

function killProfileBrowsers() {
  try {
    // 只杀当前提醒进程自己的 profile。以前按 *edge-profile* 一刀切，
    // 旧提醒进程重开时会顺手把新窗口也杀掉——表现就是“弹一下立刻没了”。
    const tag = `edge-profile-v3-${process.pid}`;
    spawnSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | " +
          `Where-Object { $_.CommandLine -like '*${tag}*' } | ` +
          "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
      ],
      { stdio: "ignore", timeout: 8000, windowsHide: true }
    );
  } catch {}
}

function closeBrowser() {
  // 先按 profile 结束实例（唯一可靠的方式），再用 pid 兜底
  killProfileBrowsers();
  if (!browser || browser.killed) return;
  try {
    spawnSync("taskkill", ["/PID", String(browser.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {
    try { browser.kill(); } catch {}
  }
}

/* ---------------- 服务 ---------------- */

function readShowingFile() {
  try {
    const arr = JSON.parse(readFileSync(SHOWING, "utf8").replace(/^\uFEFF/, ""));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeShowingFile(arr) {
  try {
    mkdirSync(dirname(SHOWING), { recursive: true });
    writeFileSync(SHOWING, JSON.stringify(arr), "utf8");
  } catch {}
}

/** 开窗前登记：这个（这些）任务正贴在屏幕上，巡检别重复开窗 */
function markShowing() {
  if (state.demo) return; // 演示/自检不占真实巡检的在屏名额
  const ids = [...new Set(queue.map((q) => q && q.id).filter(Boolean))];
  if (!ids.length) return;
  const now = Date.now();
  const keep = readShowingFile().filter(
    (x) => x && x.id && now - Number(x.at || 0) < SHOWING_STALE_MS && !ids.includes(x.id)
  );
  writeShowingFile([...keep, ...ids.map((id) => ({ id, at: now }))]);
}

function clearShowing() {
  // 已被接管：showing 是新窗口的登记，别替它清
  if (lockPid() && lockPid() !== process.pid) return;
  const ids = new Set(queue.map((q) => q && q.id).filter(Boolean));
  if (!ids.size) return;
  writeShowingFile(readShowingFile().filter((x) => x && !ids.has(x.id)));
}

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  clearShowing();
  clearLock();
  closeBrowser();
  if (server) server.close();
  setTimeout(() => process.exit(code), 200);
}

// 被 Ctrl+C / SIGTERM / 控制台关闭收走时，窗口一起带走。
// 注意 taskkill /F 走的是 TerminateProcess，任何 handler 都不会执行——
// 那种情况留给下次启动时的 killStaleBrowser()。
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => shutdown(0));
}
process.on("exit", () => {
  try {
    closeBrowser();
  } catch {}
});

/* ---------------- 分离模式 ---------------- */

// automation 调 --detach 时：父进程立刻退出，启动它的控制台随之消失，
// 真正的窗口服务留在后台。避免屏幕上多出一个黑框。
if (process.argv.includes("--detach")) {
  const args = process.argv.slice(2).filter((a) => a !== "--detach");
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  process.exit(0);
}

server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");

  if (url.pathname === "/app.css" || url.pathname === "/swarm.js") {
    const f = url.pathname === "/app.css" ? "app.css" : "swarm.js";
    try {
      res.writeHead(200, {
        "Content-Type": url.pathname === "/app.css" ? "text/css; charset=utf-8" : "application/javascript; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(readFileSync(join(APP, f), "utf8"));
    } catch {
      res.writeHead(404).end();
    }
    return;
  }
  if (url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(HTML);
    return;
  }
  if (url.pathname === "/api/when") {
    // 温和面板里那句话交给后端解析（全站同一份，不在页面里再写一套正则）
    const q = url.searchParams;
    const w = parseWhen(q.get("raw") || "", {
      mode: q.get("mode") || "due",
      anchorMs: Number(q.get("anchor_ms") || 0) || 0,
    });
    json(res, { ...w, now: Date.now() });
    return;
  }
  if (url.pathname === "/close" && req.method === "POST") {
    // 温和窗口的 X：关了就是关了。由服务端关浏览器，避免 window.close 被浏览器拦住。
    if (STAGE !== "chase") {
      res.writeHead(204, { "Cache-Control": "no-store" }).end();
      shutdown(0);
      return;
    }
    res.writeHead(403).end();
    return;
  }
  if (url.pathname === "/ping") {
    // 弹窗页面每 1.5 秒报一次活；用来区分「Edge 启动器退出」和「窗口真被关了」
    lastPagePing = Date.now();
    res.writeHead(204, { "Cache-Control": "no-store" }).end();
    return;
  }
  if (url.pathname === "/state") {
    const why = lockReason();
    json(res, {
      title: displayTitle(),
      shortTitle: state.title,
      parentTitle: state.parentTitle || null,
      note: state.note || null,
      dueAt: state.dueAt,
      id: state.id,
      minutesLeft: minutesLeft(),
      snoozeCount: Number(state.snoozeCount || 0),
      maxSnooze: MAX_SNOOZE,
      lockBeforeMinutes: LOCK_BEFORE_MINUTES,
      locked: !!why,
      lockReason: why,
      // 最后一小时那条：页面据此收起所有按钮，只剩「去面板完成」
      final: Boolean(state.final),
      // v2：soft = 右下角温和卡片（可能一次列多条），chase = 全屏追杀页
      mode: state.mode,
      stage: STAGE,
      // 汇总窗口用它显示「11月19日 新增任务」
      date: STAGE === "digest" ? queue[0].date || null : null,
      items:
        STAGE === "digest"
          ? queue[0].items || []
          : STAGE === "chase"
          ? state.groupItems || []
          : queue.map((q) => ({
              id: q.id,
              title: q.title,
              due_at: q.due_at || null,
              label: q.label || null,
              label_kind: q.label_kind || null,
              next_at: q.next_at || null,
              chase_at: q.chase_at || null,
              chase_text: q.chase_text || null,
            })),
      index: qi + 1,
      total: queue.length || 1,
      // 这一轮还有下一条时，把下一条的名字带上：窗口上写「下一件：xxx」，
      // 用户才知道是在处理排队的不同任务，而不是同一条在循环弹
      nextTitle: queue[qi + 1] ? queue[qi + 1].title || null : null,
      // 被 Alt+F4 关掉又拽回来的次数：页面拿它来骂人
      reopened: reopenCount,
    });
    return;
  }
  if (url.pathname === "/challenge") {
    // 先回库拿最新次数：用户可能刚在面板上拖过一次，难度和锁死判断都得跟库里一致
    syncMeta();
    try {
      // 门禁题只发给真正要动手的人：延后按次数升级，关门固定三位数
      const forType = url.searchParams.get("for") === "ack" ? "ack" : "snooze";
      if (forType === "ack" && state.mode !== "chase" && !lockReason()) {
        json(res, { ok: false, message: "这道题只在最后关头出现。" }, 409);
        return;
      }
      const why = forType === "snooze" ? lockReason() : null;
      if (why) {
        json(res, {
          ok: false,
          locked: true,
          lockReason: why,
          message: why === "deadline" ? LOCKED_CLOSE_MSG : LOCKED_MSG,
        });
        return;
      }
      json(res, { ok: true, ...issueChallenge(forType) });
    } catch (e) {
      // 出题失败就让用户重试，别把请求挂在那儿
      console.error("[challenge]", e);
      if (!res.headersSent) json(res, { ok: false, message: "题目没出出来，再点一次。" }, 500);
    }
    return;
  }
  if (url.pathname === "/action" && req.method === "POST") {
    let payload = {};
    try {
      payload = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const result = doAction(payload.type || "ack", payload);

    // 队列里还有下一条：不关窗，让页面刷新成下一个任务
    if (result.ok && queue.length && qi < queue.length - 1) {
      qi++;
      loadCurrent();
      json(res, { ...result, next: true, index: qi + 1, total: queue.length });
      return;
    }

    json(res, { ...result, next: false, index: qi + 1, total: queue.length || 1 });
    // 只有真的改成功了才收工。失败时留着窗口和接口，
    // 让用户看到后端的原话后还能再点一次（超时兜底仍在下面的 setTimeout 里）。
    if (result.ok) {
      actionDone = true;
      clearGuard();
      if (pendingChase.length) handoffToChase(pendingChase);
      setTimeout(() => shutdown(0), 900);
    }
    return;
  }
  res.writeHead(204);
  res.end();
});

/* ---------------- 自检 ---------------- */

async function selfTest() {
  // 自检只验接口通不通，不能真写库：借演示模式让 doAction 走空转分支
  state.demo = true;
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const checks = [];

  const page = await fetch(base + "/");
  const html = await page.text();
  checks.push(["首页返回 HTML", page.ok && (html.includes("别装了") || html.includes("温和提醒"))]);

  const st = await (await fetch(base + "/state")).json();
  // dueAt 允许为 null（无截止时间的任务也会提醒），只要字段在就算通过
  checks.push(["state 可读", st.title === state.title && "dueAt" in st]);

  const post = async (body) =>
    (await fetch(base + "/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })).json();

  // 门禁自检：追杀页答错必须被挡回去，答对才放行（--demo 会把答案一起带回来）
  const prevMode = state.mode;
  state.mode = "chase";
  const q1 = await (await fetch(base + "/challenge?for=ack")).json();
  const bad = await post({ type: "ack", challengeId: q1.id, answer: q1.answer + 1 });
  checks.push(["答错不放行", bad.ok === false && bad.gate === "challenge"]);
  const q2 = await (await fetch(base + "/challenge?for=ack")).json();
  const good = await post({ type: "ack", challengeId: q2.id, answer: q2.answer });
  checks.push(["答对才放行", good.ok === true]);

  state.mode = prevMode;
  const act = await post({ type: "ack" });
  checks.push(["动作接口可用", act.ok === true]);

  for (const [name, ok] of checks) console.log(`${ok ? "[ OK ]" : "[FAIL]"} ${name}`);
  const failed = checks.filter(([, ok]) => !ok).length;
  console.log(failed ? `自检失败 ${failed} 项` : "自检全部通过");
  closing = true;
  server.close();
  process.exit(failed ? 1 : 0);
}

/* ---------------- 启动 ---------------- */

// 队列第一条也要走一遍 loadCurrent：note（用户自己写的备注）和 parentTitle
// 都只在那里解析，漏掉这一步弹窗就只剩一个光秃秃的标题。
if (queue.length) loadCurrent();
if (!selftest) markShowing(); // 先把「我正贴着谁」写进登记簿，巡检看到就让路

// final 窗口可能一挂就是几十分钟：定期续期，别让巡检在登记簿过期后又开一只
if (state.final && !selftest) {
  setInterval(() => {
    try {
      markShowing();
    } catch {}
  }, 5 * 60e3).unref();
}

// 用户可能跳去面板把任务勾了完成，或者干脆放弃/删了。
// 面板不会反过来通知我们，只能自己每 10 秒问一句：处理完就收工。
if (!selftest && state.id && !state.demo) {
  setInterval(() => {
    if (taskClosed()) {
      console.log("（任务已在面板处理，收工）");
      shutdown(0);
    }
  }, 10e3).unref();
}
syncMeta(); // 先把已延次数和 DDL 读回来，锁死判断才准
server.listen(Number(argOf("--port") || 0), "127.0.0.1", () => {
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}`;

  if (selftest) return selfTest();

  // 没有队列也没有 id：说明没人给它活儿干。直接退出，不要弹一个假窗口
  // （--demo 例外：演示模式本来就不需要真实任务）
  if (!state.id && !state.demo) {
    console.log("没有待提醒的任务（需要 --queue <file>，或用 --demo 演示）");
    return shutdown(0);
  }

  // 紧急停止：ddl-guard/data/remind-stop 存在时，连窗都不开
  if (!noOpen && userStopped()) {
    console.log("[stop] 检测到 remind-stop，停止提醒");
    return shutdown(0);
  }

  // 上一个进程已经把重开预算用完：这次连窗都不开，直接标记处理，防止 alarm 反复拉起
  if (!noOpen && budgetBlocked()) {
    stopByGuard("这个任务的重开预算已用完，不再弹窗");
    return;
  }

  console.log(`蟑螂已就位：${state.title}`);
  console.log(`地址 ${url}${noOpen ? "（--no-open，没有自动弹窗）" : ""}`);
  if (!noOpen) openBrowser(url);

  // 紧急停止文件出现时，连已经开着的窗口也一起收掉，不用等下一次重开
  if (!selftest) {
    setInterval(() => {
      if (userStopped()) {
        console.error("[stop] 检测到 remind-stop，关闭当前窗口");
        shutdown(0);
      }
    }, 1000).unref();
  }

  // 最后一小时那条不按 timeoutMs 关：任务没处理，窗口就该一直在（关了也会被拽回来）。
  // 但它必须有尽头 —— 以前是「永远挂着」，结果一条 12:00 截止的任务，弹窗从 11:02
  // 一直挂到 14:00（逾期两小时）还在。现在改成「过了截止时间再给 10 分钟就撤」。
  if (!state.final) {
    setTimeout(() => {
      // 规则①：面板收起前用户没操作 → 自动把提醒挪到「现在 + 15 分钟」。
      // 抑制窗用 preset（规则②）：新节点前 15 分钟、后 20 分钟里的旧节点都不再执行。
      if (!closing && !state.demo && STAGE === "soft") {
        const ids = [...new Set(queue.filter((q) => q && q.id && q.mode !== "chase").map((q) => q.id))];
        for (const id of ids) {
          try {
            const r = runTasks(["snooze", id, "--minutes", "15", "--mode", "preset"]);
            if (!r.ok) console.error("[timeout] 自动延后失败：", r.message || "");
          } catch (e) {
            console.error("[timeout] 自动延后异常：", e.message);
          }
        }
        console.log(`（超时没操作，${ids.length} 条已自动挪到 15 分钟后）`);
        // 温和让路了，排在后面的追杀照旧接力，不因超时丢掉
        if (pendingChase.length) handoffToChase(pendingChase);
      } else {
        console.log("（超时，自动关闭）");
      }
      shutdown(0);
      // 后面还排着追杀时，温和只等 3 分钟：不能让一张没人理的温和卡片把追杀压 15 分钟
    }, pendingChase.length ? Math.min(timeoutMs, 3 * 60e3) : timeoutMs).unref();
  } else {
    const dueMs = Date.parse(state.dueAt || "");
    const giveUpAt = Number.isFinite(dueMs) ? dueMs + FINAL_GRACE_MS : Date.now() + timeoutMs;
    setTimeout(() => {
      console.log("（已过截止时间，最后一小时提醒到此为止）");
      shutdown(0);
    }, Math.max(1000, giveUpAt - Date.now())).unref();
  }
});
