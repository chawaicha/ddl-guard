#!/usr/bin/env node
/**
 * DDL Guard 面板：把库里的事实摆到桌面上。
 *
 * 职责边界：
 *   - 只做「展示」和「确定性操作」（完成 / 延后 / 删除）
 *   - 不做任何判断：新增、解析、时间换算都留在应用自己的脚本里
 *   - 密钥只在本地进程里，页面拿不到
 *
 * 用法：
 *   node panel.mjs            # 起服务并打开浏览器
 *   node panel.mjs --no-open  # 只起服务
 */

import http from "node:http";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";
import { chat } from "./llm.mjs";
import { parseWhen, parseWhenSmart, whenText } from "./when.mjs";
import { understand } from "./understand.mjs";
import { chaseText, normalizeAutoTiers, DEFAULT_AUTO_TIERS } from "./plan.mjs";
import { createSupervision, cancelSupervision, listSupervisions, viewByToken, renderPage, supervisionOf, envGet } from "./supervise.mjs";
import { startClipWorker } from "./clip-worker.mjs";
import { classifyClipboard } from "./task-intent.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const STEPS_FILE = join(WORKSPACE, "ddl-guard", "data", "steps.json");
const STEP_RULES = join(HERE, "..", "references", "step-rules.md");
const SPLIT_RULES = join(HERE, "..", "references", "split-rules.md");
const SHAPE_RULES = join(HERE, "..", "references", "shape-rules.md");
const SPLIT_TMP = join(WORKSPACE, "ddl-guard", "data", ".subtasks-tmp.json");
const TASKS = join(HERE, "tasks.mjs");
const CLIP = join(HERE, "clip.mjs");
const APP_DIR = join(HERE, "..", "assets", "app");
/* 表现层只有一套：assets/app。白名单静态文件，避免任意读盘 */
const STATIC = {
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "application/javascript; charset=utf-8"],
  "/api.js": ["api.js", "application/javascript; charset=utf-8"],
};
const PORT = Number(process.env.DDLG_PANEL_PORT || 47823);
const PUB_PORT = Number(process.env.DDLG_PUB_PORT || 47824);
const TUNNEL_FILE = join(WORKSPACE, "ddl-guard", "data", "tunnel.json");

/** 读 tunnel.json。注意：它只代表「曾经建成过」一个地址，不代表那个地址现在还活着 */
function readTunnel() {
  try {
    const t = JSON.parse(readFileSync(TUNNEL_FILE, "utf8"));
    return t && typeof t.url === "string" ? t : null;
  } catch {
    return null;
  }
}

let tunnelProbe = { url: "", at: 0, live: false };

/**
 * 本机在局域网里的地址。同一 WiFi 下的室友、同组同学用这个能连上本机的只读口。
 * 虚拟网卡（VMware / VirtualBox / Hyper-V / WSL）也会报 IPv4，但别人连不进去，
 * 所以按网卡名字打负分，再优先挑 WLAN / 以太网这类真网卡。
 */
function lanIPv4() {
  const virtual = /vmnet|vmware|virtualbox|hyper-?v|vethernet|loopback|bluetooth|^tap|^tun|docker|wsl|npcap/i;
  const real = /^(wlan|wi-?fi|无线|以太网|ethernet)/i;
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== "IPv4" || a.internal) continue;
      if (a.address.startsWith("169.254.")) continue; // 没拿到 DHCP 的自分配地址
      out.push({ address: a.address, score: (virtual.test(name) ? -10 : 0) + (real.test(name) ? 5 : 0) });
    }
  }
  if (!out.length) return "";
  out.sort((x, y) => y.score - x.score);
  return out[0].address;
}

/**
 * 本机 DNS 解析不了 trycloudflare 的随机子域（手机热点、校园网很常见），
 * 但域名在公网上是真的发布了。这种情况不能算隧道失效，否则会把能用的地址退掉。
 */
async function publiclyResolvable(host) {
  for (const server of ["8.8.8.8", "1.1.1.1", "223.5.5.5"]) {
    try {
      const r = new Resolver({ timeout: 4000, tries: 1 });
      r.setServers([server]);
      const addrs = await r.resolve4(host);
      if (addrs && addrs.length) return true;
    } catch {}
  }
  return false;
}

/** 隧道地址到底还通不通。缓存 20 秒：不缓存的话每点一次弹窗都要等一次网络往返 */
async function tunnelAlive(url) {
  if (tunnelProbe.url === url && Date.now() - tunnelProbe.at < 20_000) return tunnelProbe.live;
  let live = false;
  try {
    const r = await fetch(url.replace(/\/+$/, "") + "/health", { signal: AbortSignal.timeout(6000) });
    live = r.ok && (await r.text()).includes("ok");
  } catch (e) {
    if (e.cause && e.cause.code === "ENOTFOUND") {
      let host = "";
      try { host = new URL(url).hostname; } catch {}
      live = Boolean(host) && (await publiclyResolvable(host));
    } else {
      live = false;
    }
  }
  tunnelProbe = { url, at: Date.now(), live };
  return live;
}

/**
 * 监督页要发出去，必须是个别人能打开的地址：优先用隧道，退回到本机只读口。
 *
 * 这里必须真探一次活。tunnel.json 里有地址只说明「当时建成过」，而临时隧道
 * 重起就换地址、被 Cloudflare 清掉也不会通知我们。只看一眼有没有地址就发出去，
 * 结果就是监督人点开一片空白 —— 而这是要发给别人看的东西，最难看的一种失败。
 */
/**
 * 外部静态站（Cloudflare Pages 之类）。
 * 配了 SUPERVISE_BASE 就优先用它：链接永久有效，对方不用和你在同一个网络，
 * 你电脑关机也照样打得开。没配就退回「隧道 / 局域网」那套。
 */
function extBase() {
  return envGet("SUPERVISE_BASE").replace(/\/+$/, "");
}

async function publicBase() {
  const local = `http://127.0.0.1:${PUB_PORT}`;
  const ip = lanIPv4();
  const lanBase = ip ? `http://${ip}:${PUB_PORT}` : "";
  const t = readTunnel();
  if (!t || !t.url.startsWith("https://")) {
    return {
      base: lanBase || local,
      lanBase,
      viaTunnel: false,
      note: lanBase
        ? "公网隧道没建，外网的人打不开。要给不在同一网络的人看，先跑一次：node tunnel.mjs start"
        : "没有公网隧道，也没找到局域网地址，这条链接只有这台电脑能打开。",
    };
  }
  if (await tunnelAlive(t.url)) return { base: t.url.replace(/\/+$/, ""), lanBase, viaTunnel: true, note: "" };
  console.warn(`隧道地址 ${t.url} 已经连不上了，监督链接退回局域网口`);
  return {
    base: lanBase || local,
    lanBase,
    viaTunnel: false,
    note: lanBase
      ? "公网隧道已经失效了（临时隧道重起就换地址）。要给外网的人看，先跑一次：node tunnel.mjs start"
      : "公网隧道已经失效，也没找到局域网地址，这条链接只有这台电脑能打开。",
  };
}
const noOpen = process.argv.includes("--no-open");

/**
 * 起一个 tasks.mjs 子进程并等它说完话。
 * 必须异步（spawn 而非 spawnSync）：tasks.mjs 一次要跑 1~3 秒，
 * 同步调用会把整个服务卡住，用户点「加一条」就要排队等列表刷新跑完。
 */
function runNode(script, args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [script, ...args], { windowsHide: true });
    let out = "";
    let err = "";
    p.stdout.setEncoding("utf8");
    p.stderr.setEncoding("utf8");
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => resolve({ ok: false, out, err: e.message }));
    p.on("close", (code) => resolve({ ok: code === 0, out, err }));
  });
}

async function runTasks(args) {
  const r = await runNode(TASKS, args);
  if (!r.ok) return { ok: false, message: (r.err || r.out || "").trim().slice(0, 300) };
  return { ok: true, message: (r.out || "").trim() };
}

async function listTasks() {
  // 面板主列表只拿待办：已完成的会按 due_at 升序永远排在最前，
  // 攒够 200 条就把窗口占满，待办集体「消失」（P1-1）
  const r = await runNode(TASKS, ["list", "--json", "--limit", "200"]);
  if (!r.ok) throw new Error((r.err || "").trim() || "读取任务失败");
  return JSON.parse(r.out || "[]");
}

/** 按 id 找单条时要看全量（含已完成）：走独立窗口，不跟待办抢那 200 个名额 */
async function listAllTasks() {
  const r = await runNode(TASKS, ["list", "--json", "--all", "--limit", "200"]);
  if (!r.ok) throw new Error((r.err || "").trim() || "读取任务失败");
  return JSON.parse(r.out || "[]");
}

/** 已完成：单独一枪、单独 limit，绝不和待办抢窗口（P1-1 / P3） */
async function listDoneTasks() {
  const r = await runNode(TASKS, ["list", "--json", "--done", "--limit", "50"]);
  if (!r.ok) throw new Error((r.err || "").trim() || "读取已完成失败");
  return JSON.parse(r.out || "[]");
}

function runClip(args) {
  const r = spawnSync(process.execPath, [CLIP, ...args], { encoding: "utf8", windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}

function readSettings() {
  const r = runClip(["settings"]);
  try {
    return JSON.parse(r.out || "{}");
  } catch {
    return { capture: true, intervalMinutes: 30, running: false, queued: 0 };
  }
}

/** 追杀时刻的全局默认（设置页那个开关和预设）。
 *  单条任务设过（remind_plan 里 chase 带 custom）的不受它影响。
 */
function readChaseDefaults() {
  let s = {};
  try {
    s = JSON.parse(readFileSync(join(WORKSPACE, "ddl-guard", "data", "settings.json"), "utf8").replace(/^\uFEFF/, "")) || {};
  } catch {
    s = {};
  }
  const c = s.chase && typeof s.chase === "object" ? s.chase : null;
  const enabled = !c || c.enabled !== false;
  let minutes = c ? Math.round(Number(c.minutes)) : NaN;
  if (!Number.isFinite(minutes)) minutes = 60;
  return { enabled, minutes, isDefault: !c };
}

/** 自动提醒的全局设置（开关 + 四档） */
function autoSettingsView() {
  const s = readSettingsRaw();
  const tiers = normalizeAutoTiers(s.autoTiers);
  return {
    autoRemind: s.autoRemind !== false,
    autoTiers: tiers.length ? tiers : DEFAULT_AUTO_TIERS,
  };
}

const SETTINGS_FILE = join(WORKSPACE, "ddl-guard", "data", "settings.json");
function readSettingsRaw() {
  try {
    return JSON.parse(readFileSync(SETTINGS_FILE, "utf8").replace(/^\uFEFF/, "")) || {};
  } catch {
    return {};
  }
}
function writeSettingsRaw(patch) {
  const s = { ...readSettingsRaw(), ...patch };
  mkdirSync(dirname(SETTINGS_FILE), { recursive: true });
  writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2), "utf8");
}

/* ---------------- 拆解（「AI 帮我开个头」） ---------------- */
//
// 规则住在 references/step-rules.md，模型走 llm.mjs（默认直连 DeepSeek）。
// 结果只缓存在本地 data/steps.json —— 它是展示层缓存，不是任务数据。

function readSteps() {
  try {
    return JSON.parse(readFileSync(STEPS_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeSteps(map) {
  mkdirSync(dirname(STEPS_FILE), { recursive: true });
  writeFileSync(STEPS_FILE, JSON.stringify(map, null, 2), "utf8");
}

function loadStepRules() {
  if (!existsSync(STEP_RULES)) return "把任务拆成 3 个 20 字以内的具体动作，输出 JSON：{\"steps\":[...]}";
  return readFileSync(STEP_RULES, "utf8").replace(/^\uFEFF/, "");
}

async function makeSteps(task) {
  const rules = loadStepRules();
  const ctx = [
    "任务：" + task.title,
    task.action ? "要求：" + task.action : "",
    task.due_at ? "截止：" + task.due_at : "截止：通知里没写",
    task.source_text ? "原通知：" + String(task.source_text).slice(0, 300) : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const r = await chat(
      [
        { role: "system", content: rules },
        { role: "user", content: ctx },
      ],
      { json: true, temperature: 0.4, maxTokens: 1500 }
    );

    let parsed;
    try {
      parsed = JSON.parse(r.content);
    } catch {
      throw new Error("模型没按格式返回：" + r.content.slice(0, 120));
    }
    const steps = (Array.isArray(parsed) ? parsed : parsed.steps || [])
      .map((x) => String(typeof x === "string" ? x : x.text || "").trim())
      .filter(Boolean)
      .slice(0, 4);
    if (!steps.length) throw new Error("模型没给出可用的步骤");
    return { steps, ms: r.ms };
  } catch {
    // 没有模型 key / 模型超时：用可解释的本地起步模板，保证「AI 三个步骤」按钮可用
    return {
      steps: [
        `先花 10 分钟把「${task.title}」拆成 3 个最小动作，只写下第一步`,
        `做最小的那一下：${task.action ? String(task.action).slice(0, 30) : "打开材料，先写第一行"}`,
        "留 10 分钟检查命名、格式和提交入口，别在最后一步返工",
      ],
      ms: 0,
      byTemplate: true,
    };
  }
}

/* ---------------- 倒排工期（大任务 → 子任务） ---------------- */

function loadSplitRules() {
  if (!existsSync(SPLIT_RULES))
    return '把大任务拆成 2~5 个带截止时间的小任务，输出 {"subtasks":[{"title","due_at","due_text","action"}]}';
  return readFileSync(SPLIT_RULES, "utf8").replace(/^\uFEFF/, "");
}

/** 北京时间，给模型一个不会算错「今天」 */
function bjNowText() {
  const f = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return f.format(new Date());
}

function bjText(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function pickJson(text) {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("模型没按格式返回：" + raw.slice(0, 120));
  return JSON.parse(body.slice(start, end + 1));
}

async function makeSubtasks(task) {
  const ctx = [
    "今天：" + bjNowText() + "（北京时间）",
    "大任务：" + task.title,
    task.action ? "要交什么：" + task.action : "",
    task.due_at ? "最终截止：" + bjText(task.due_at) : "",
    task.source_text ? "原通知：" + String(task.source_text).slice(0, 400) : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const r = await chat(
      [
        { role: "system", content: loadSplitRules() },
        { role: "user", content: ctx },
      ],
      { json: true, temperature: 0.3, maxTokens: 1400 }
    );

    const parsed = pickJson(r.content);
    const subs = (Array.isArray(parsed) ? parsed : parsed.subtasks || [])
      .filter((x) => x && String(x.title || "").trim())
      .slice(0, 6);
    if (!subs.length) throw new Error("这条不像需要拆的大任务");
    return { subtasks: subs, ms: r.ms };
  } catch {
    // 没有模型 key / 模型超时：按倒排工期造 3 段，截止时间夹在现在和父截止之间
    const due = Date.parse(task.due_at || "");
    const now = Date.now();
    const span = Number.isFinite(due) ? Math.max(30 * 60e3, due - now) : 3 * 3600e3;
    const at = (f) => new Date(now + Math.max(5 * 60e3, span * f)).toISOString();
    const title = task.title;
    return {
      subtasks: [
        { title: `整理「${title}」的要求和材料`, due_at: at(0.3), action: "先把要交的东西和评判标准找齐" },
        { title: `完成「${title}」的主体`, due_at: at(0.65), action: "只做主体，不纠结排版" },
        { title: `检查并提交「${title}」`, due_at: at(0.9), action: "检查命名、格式和提交入口" },
      ],
      ms: 0,
      byTemplate: true,
    };
  }
}

/* ---------------- 任务体量（卡片上该给哪个按钮） ---------------- */

function loadShapeRules() {
  if (!existsSync(SHAPE_RULES))
    return '判断这件事是 big（需要分阶段完成的大活）还是 small（一次动作能了事），只输出 {"shape":"big|small","why":"理由"}';
  return readFileSync(SHAPE_RULES, "utf8").replace(/^\uFEFF/, "");
}

/**
 * 建任务时判一次大/小。判不出来的情况下宁可抛错 —— 调用方会退回 tasks.mjs 的规则兜底，
 * 卡片照样有一个主按钮，不会因为模型抽风就没按钮。
 */
async function makeShape({ title, action, due_at }) {
  const ctx = [
    "今天：" + bjNowText() + "（北京时间）",
    "任务：" + title,
    action ? "要求：" + action : "要求：原文没写细节",
    due_at ? "截止：" + bjText(due_at) : "截止：没有明确截止时间",
  ]
    .filter(Boolean)
    .join("\n");

  const r = await chat(
    [
      { role: "system", content: loadShapeRules() },
      { role: "user", content: ctx },
    ],
    { json: true, temperature: 0.1, maxTokens: 1500 }
  );

  const j = pickJson(r.content);
  const shape = String(j.shape || "").trim().toLowerCase();
  if (shape !== "big" && shape !== "small") throw new Error("模型没给出大小判定");
  return { shape, why: String(j.why || "").slice(0, 40), ms: r.ms };
}

/* 「加一条」把一句话拆成 标题 / 说明 / 核对 / 截止 / 追杀。
   走和「复制即生成」同一份规则（references/extraction-rules.md + context/校历.md），
   面板这里不再另写一套 prompt —— 时间也交给它，本地 parseWhen 只做超时兜底。 */
// 实测：精简 prompt 后 4~6 秒；原来 12 秒 < 模型实际 15~35 秒，等于每次都超时降级
const SAY_TIMEOUT_MS = 20000;

function stripSayTime(say) {
  let t = String(say || "");
  t = t.replace(/(截止|到期|ddl|deadline)\s*(在|于|是|为)?/gi, " ");
  t = t.replace(/(大后天|后天|明天|明日|明晚|明早|明儿|今天|今日|今晚|今早|今儿|这周|本周|下周)/g, " ");
  t = t.replace(/(?:周|星期|礼拜)[一二三四五六日天]/g, " ");
  t = t.replace(/\d{1,2}\s*月\s*\d{1,2}\s*[日号]?/g, " ");
  t = t.replace(/(^|[^\d])\d{1,2}\s*[日号]/g, " ");
  t = t.replace(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)\s*\d{1,2}\s*[:：]\s*\d{1,2}/g, " ");
  t = t.replace(/\d{1,2}\s*[:：]\s*\d{1,2}/g, " ");
  t = t.replace(
    /(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?\s*[0-9零〇一二两三四五六七八九十]{1,3}\s*[点时時]\s*(半|[0-9零〇一二三四五六七八九十]{0,3})\s*分?/g,
    " "
  );
  t = t.replace(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)/g, " ");
  t = t.replace(/[，,。；;、]?\s*(之前|以前|前)\s*$/g, " ");
  return t.replace(/\s+/g, " ").replace(/^[，,。；;、\s]+|[，,。；;、\s]+$/g, "").trim();
}

/**
 * 从群通知里抠一个像任务名的短标题。
 * 模型超时/没给标题时，不能把整段原文（尤其带 @全体成员）当标题写进库。
 */
function cleanClipboardTitle(say) {
  let s = String(say || "").replace(/\s+/g, " ").trim();
  s = s.replace(/^@[^\s]+\s*/, "");
  s = s.replace(/^(全体成员|所有人|各位|大家)[：:，,\s]*/, "");
  s = s.replace(/^【[^】]{0,20}】\s*/, "");
  s = s.replace(/^(通知|公告)[：:\s]*/, "");
  const t = stripSayTime(s);
  const clauses = t.split(/[，,。；;！!？?、\n]/).map((x) => x.trim()).filter(Boolean);
  const CUE =
    /(活动|会议|讲座|比赛|演出|培训|考试|作业|任务|报名|接龙|签到|打卡|集合|开会|班会|答辩|报告|论文|实验|体测|志愿|招新|排练|彩排|领取|办理|缴费|注册|检查|提交|动员会|分享会)/;
  let pick = clauses.find((c) => CUE.test(c)) || clauses[0] || t;
  pick = pick.replace(/^(请大家|请|大家|同学们|各位)[：:，,\s]*/, "");
  // 「在体育馆有一场免费的街舞社随机舞蹈活动」→「街舞社随机舞蹈活动」
  pick = pick.replace(/^.*?有(?:一场|一次|一个)?/, "");
  // 「在二教 305 开期末复习动员会」→「期末复习动员会」
  pick = pick.replace(/^.*?(?:开|举行|举办|召开)/, "");
  pick = pick.replace(/^(一场|一次|一个|免费的|免费|超级|非常|特别)+/, "");
  pick = pick.replace(/^[前后]\s*/, "");
  pick = pick.replace(/^在(?:群里|群内|群里头)\s*/, "");
  pick = pick.replace(/^在[^，。]{0,8}(?:里|内|中|馆|楼|室|场|门口|教室|操场)\s*/, "");
  const ev =
    /([^，。！!\s]{2,30}(?:活动|会议|讲座|比赛|演出|培训|考试|作业|任务|报名|接龙|答辩|报告|论文|实验|体测|志愿|招新|班会|动员会|分享会))/;
  const m = ev.exec(pick);
  if (m) pick = m[1];
  pick = pick.replace(/^[的·\s]+/, "").replace(/[。！!，,；;\s]+$/, "").trim();
  return pick.slice(0, 30);
}

/* 模型没听出来时兜一手：只有句子里明确说了「追杀 / 强提醒 / 拦我」才认，
   否则「提前一天提醒我」这种温和提醒会被误当成追杀。 */
const CHASE_WORDS = /追杀|强提醒|拦我|拦住|卡我|不让我交|做题|蟑螂/;
const HAN_DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function hanNum(s) {
  const t = String(s || "").trim();
  if (!t) return NaN;
  if (/^\d+$/.test(t)) return Number(t);
  if (t === "十") return 10;
  const m = t.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? HAN_DIGIT[m[1]] : 1) * 10 + (m[2] ? HAN_DIGIT[m[2]] : 0);
  if (t.length === 1 && HAN_DIGIT[t] !== undefined) return HAN_DIGIT[t];
  return NaN;
}

/* 一句话里可能同时有「追杀」和「提醒」两种时间量，所以要按出现位置分别归类，
   不能一看到追杀词就把整句的提醒都丢掉。
   老实现取错了捕获组（正则只有 2 个分组却取 m[3]），单位永远是 undefined，
   于是「截止前 1 小时」被当成 1 分钟、再被 5 分钟下限挡掉 → 兜底永远拿不到追杀时刻。 */
const OFFSET_RE =
  /(?:提前|截止前|到期前)\s*(半|[0-9零〇一二两三四五六七八九十]+)\s*(?:个)?\s*(半)?\s*(小时|钟头|分钟|分|天)/g;
/* 一句话里常有「提前X提醒我」和「截止前Y追杀我」两段，
   必须按「这个数字所在的那一小句」判断归属，否则会把提醒当成追杀。 */
const CLAUSE_SEP = /[\s，,。;；！!？?、：:\n]/;
const CHASE_HINT = /追杀|蟑螂|拦我|拦住|卡我|不让我交|强提醒|硬拦/;
const REMIND_HINT = /提醒|叫我|叫一声|通知我|温和/;

/** 取匹配所在的小句（用标点和空白切） */
function clauseAt(s, index) {
  let a = index;
  while (a > 0 && !CLAUSE_SEP.test(s[a - 1])) a--;
  let b = index;
  while (b < s.length && !CLAUSE_SEP.test(s[b])) b++;
  return s.slice(a, b);
}

/** 扫出句子里每一个「提前X / 截止前X」的量 */
function scanOffsets(say) {
  const s = String(say || "");
  const out = [];
  const re = new RegExp(OFFSET_RE.source, "g");
  let m;
  while ((m = re.exec(s)) !== null) {
    let n = m[1] === "半" ? 0.5 : hanNum(m[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    // 「一个半小时」「两个半小时」= 1.5 / 2.5 小时
    if (m[2] === "半") n += 0.5;
    const unit = m[3];
    let mins = unit === "天" ? n * 1440 : unit === "小时" || unit === "钟头" ? n * 60 : n;
    // 「1 小时 45 分钟」这种复合写法
    if (unit === "小时" || unit === "钟头") {
      const t = /^\s*([0-9零〇一二两三四五六七八九十]{1,3})\s*分/.exec(s.slice(re.lastIndex, re.lastIndex + 10));
      if (t) {
        const extra = hanNum(t[1]);
        if (Number.isFinite(extra)) mins += extra;
      }
    }
    const value = Math.round(mins);
    if (!(value >= 5 && value <= 7 * 1440)) continue;
    const clause = clauseAt(s, m.index);
    let kind = null;
    if (CHASE_HINT.test(clause)) kind = "chase";
    else if (REMIND_HINT.test(clause)) kind = "remind";
    out.push({ minutes: value, index: m.index, kind, clause });
  }
  return out;
}

/** 没标签时的口径：整句出现「追杀/拦我」且只有这一个数字才算追杀，其余一律算温和提醒
    （产品口径是「只有说了拦我才认」，宁可不拦，也不能把提醒误当成硬拦） */
function kindOf(x, all, whole) {
  return x.kind || (CHASE_HINT.test(whole) && all.length === 1 ? "chase" : "remind");
}

function detectChaseMinutes(say) {
  const s = String(say || "");
  const all = scanOffsets(s);
  const hit = all.filter((x) => kindOf(x, all, s) === "chase").sort((a, b) => a.index - b.index)[0];
  return hit ? hit.minutes : null;
}

function detectRemindOffset(say) {
  const s = String(say || "");
  const all = scanOffsets(s);
  const hit = all.filter((x) => kindOf(x, all, s) === "remind").sort((a, b) => a.index - b.index)[0];
  return hit ? hit.minutes : null;
}

/* 「注意不要忘带手机」「记得盖章」「必须手写」这类：漏了就白做的硬条件。
   模型不给的时候靠它兜底，否则详情页「提交前核对」整块会消失，用户以为功能没了。
   注意不要收「截止前…」这类纯时间从句，那是时间不是核对项。 */
const CHECK_HINT = /注意|记得|别忘了|别忘|不要|不许|必须|要求|要带|带上|带好|手写|打印|盖章|签名|命名/;
function detectChecks(say) {
  const s = String(say || "");
  const out = [];
  // 中文通知常没有标点、只用空格断句，所以标点和空白都当分隔
  for (const seg of s.split(/[\s，,。;；！!？?、：:\n]+/)) {
    const t = seg.trim();
    if (!t || t.length > 24 || !CHECK_HINT.test(t)) continue;
    const c = t.replace(/^(注意|记得|别忘了|别忘|请|切记|注意一下)[:：]?/, "").trim();
    if (c && !out.includes(c) && out.length < 3) out.push(c);
  }
  return out;
}

async function sayToTask(say, { nowMs = Date.now() } = {}) {
  const ruleTitle = cleanClipboardTitle(say) || stripSayTime(say).slice(0, 40) || say.slice(0, 40);
  let title = ruleTitle;
  let detail = "";
  let checks = [];
  let chaseMinutes = detectChaseMinutes(say);
  let remindOffset = detectRemindOffset(say);
  let remindAtIso = null;
  let dueMs = null;
  let dueText = null;
  let byModel = false;
  try {
    const u = await understand(say, { want: ["task"], nowMs, timeoutMs: SAY_TIMEOUT_MS });
    byModel = true;
    const looksRaw =
      !u.title || u.title.length > 32 || /^@|^【|全体成员|大家有空|纯属自愿/.test(u.title);
    if (u.title && !looksRaw) title = u.title;
    detail = u.detail || "";
    if (u.checks.length) checks = u.checks;
    // 模型有时会把「提到某个数字」误判成自定义追杀。只有原话里真的出现
    // 「追杀/拦我/不让我交/截止前…拦」这类词，才接受模型的 chase_minutes；
    // 否则保持本地规则检测（没检测到就是默认 1 小时），不让模型悄悄改成 5 分钟。
    const explicitChase =
      CHASE_HINT.test(say) || /(?:截止前|提前)[^，,。;；\n]{0,10}(?:拦|追|卡|堵)/.test(say);
    if (u.chase_minutes && explicitChase) chaseMinutes = u.chase_minutes;
    if (u.remind_offset_minutes) remindOffset = u.remind_offset_minutes;
    if (u.remind_at) remindAtIso = u.remind_at;
    if (u.due_at) {
      const ms = Date.parse(u.due_at);
      if (Number.isFinite(ms)) {
        dueMs = ms;
        dueText = u.due_text || null;
      }
    }
  } catch {
    // 模型慢/挂了：规则剥离出来的标题 + 本地时间照样能用
  }
  // 模型没给核对项时也用规则补一次：否则预览里没有「核对」chip，
  // 建出来详情页那一块也不会出现，用户会以为功能丢了。
  if (!checks.length) {
    const lk = detectChecks(say);
    if (lk.length) checks = lk;
  }
  if (!Number.isFinite(dueMs)) {
    const when = parseWhen(say, { mode: "due", nowMs });
    if (when.ok) {
      dueMs = when.ms;
      dueText = dueText || when.text;
    }
  }
  const dueOk = Number.isFinite(dueMs);
  return {
    title,
    action: detail || null,
    checks,
    chase_minutes: chaseMinutes || null,
    chase_text: chaseMinutes ? chaseText(chaseMinutes) : null,
    // 温和提醒：说「提前两小时提醒我」→ 距截止分钟数；说「今晚八点叫我」→ 绝对时刻
    remind_offset_minutes: remindOffset || null,
    remind_at: remindAtIso || null,
    due_at: dueOk ? new Date(dueMs).toISOString() : null,
    due_text: dueOk ? dueText || whenText(dueMs, nowMs) : null,
    due_ok: dueOk,
    rule_title: ruleTitle,
    by_model: byModel,
  };
}

/* 「提交前核对」：每条任务最多 3 条客观核对项。
   库里没有这一列（不想逼用户跑 SQL），就落在 data/checks.json，key 是任务 uuid。 */
const CHECKS_FILE = join(WORKSPACE, "ddl-guard", "data", "checks.json");
/* 「待确认」：勾掉带核对项的任务后用户选「是」的那些条。和核对项一样落本地 JSON，
   不为了这件事逼用户去跑 SQL。 */
const CONF_FILE = join(WORKSPACE, "ddl-guard", "data", "conf.json");
const KEEP_FILE = join(WORKSPACE, "ddl-guard", "data", "keep.json");
const KEEP_TRASH_FILE = join(WORKSPACE, "ddl-guard", "data", "keep-trash.json");
function readConf() {
  try {
    const j = JSON.parse(readFileSync(CONF_FILE, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}
function writeConf(list) {
  mkdirSync(dirname(CONF_FILE), { recursive: true });
  writeFileSync(CONF_FILE, JSON.stringify(list, null, 2), "utf8");
}

/* 待确认里点「对方收到了」的条目也要出现在「已完成」。
   任务本身就完成了的直接用任务记录；手动记的待确认没有任务行，就补一条本地完成记录。 */
const DONE_EXTRA_FILE = join(WORKSPACE, "ddl-guard", "data", "done-extra.json");
function readDoneExtra() {
  try {
    const j = JSON.parse(readFileSync(DONE_EXTRA_FILE, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}
function writeDoneExtra(list) {
  mkdirSync(dirname(DONE_EXTRA_FILE), { recursive: true });
  writeFileSync(DONE_EXTRA_FILE, JSON.stringify(list, null, 2), "utf8");
}
async function syncConfDoneExtras() {
  const conf = readConf().filter((c) => c && c.state === "ok");
  const okIds = new Set(conf.map((c) => String(c.id)));
  let extra = readDoneExtra();
  // 先清掉已经不是 ok / 已经删除的待确认
  const kept = extra.filter((x) => x && okIds.has(String(x.confId)));
  let changed = kept.length !== extra.length;
  extra = kept;
  let done = [];
  try {
    done = await listDoneTasks();
  } catch {}
  const doneIds = new Set((done || []).map((t) => String(t.id)));
  for (const c of conf) {
    const linkedDone = c.taskId && doneIds.has(String(c.taskId));
    if (linkedDone) {
      // 任务本来就在已完成里，别放两条
      const before = extra.length;
      extra = extra.filter((x) => String(x.confId) !== String(c.id));
      if (extra.length !== before) changed = true;
      continue;
    }
    if (extra.some((x) => String(x.confId) === String(c.id))) continue;
    extra.push({
      id: "cf-" + c.id,
      confId: c.id,
      taskId: c.taskId || null,
      title: c.title || "（没有标题）",
      due_at: null,
      done_at: c.confirmedAt || c.createdAt || new Date().toISOString(),
      source: "conf",
      extra: true,
    });
    changed = true;
  }
  if (changed) writeDoneExtra(extra);
  return extra;
}

function readKeep() {
  try {
    const j = JSON.parse(readFileSync(KEEP_FILE, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}
function writeKeep(list) {
  mkdirSync(dirname(KEEP_FILE), { recursive: true });
  writeFileSync(KEEP_FILE, JSON.stringify(list.slice(0, 500), null, 2), "utf8");
}
function readKeepTrash() {
  try {
    const j = JSON.parse(readFileSync(KEEP_TRASH_FILE, "utf8"));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}
function writeKeepTrash(list) {
  mkdirSync(dirname(KEEP_TRASH_FILE), { recursive: true });
  writeFileSync(KEEP_TRASH_FILE, JSON.stringify(list.slice(0, 500), null, 2), "utf8");
}
function readChecks() {
  try {
    return JSON.parse(readFileSync(CHECKS_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}
function writeChecks(m) {
  mkdirSync(dirname(CHECKS_FILE), { recursive: true });
  writeFileSync(CHECKS_FILE, JSON.stringify(m), "utf8");
}
function cleanChecks(list) {
  return (Array.isArray(list) ? list : [])
    .map((c) => String(c || "").trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((c) => c.slice(0, 40));
}

function json(res, obj, code = 200) {  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => resolve(raw));
  });
}

/* 提醒守护自愈：alarm.mjs 挂了就没人扫描，界面上表现为「提醒不弹了」。
   面板每次启动检查一次，挂了就拉起来（detached，面板退出也不影响它）。 */
function ensureAlarm() {
  try {
    if (process.env.DDLG_NO_POPUP === "1") {
      console.log("[selfheal] DDLG_NO_POPUP=1，不启动 alarm（不会弹提醒）");
      return;
    }
    const pidFile = join(WORKSPACE, "ddl-guard", "data", "alarm.pid");
    let pid = 0;
    try {
      pid = Number(readFileSync(pidFile, "utf8").trim()) || 0;
    } catch {}
    let alive = false;
    if (pid > 0) {
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {}
    }
    if (!alive) {
      const child = spawn(process.execPath, [join(HERE, "alarm.mjs")], {
        cwd: WORKSPACE,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      console.log("[selfheal] alarm 没在跑，已经拉起来");
    }
  } catch (e) {
    console.error("[selfheal] 启动 alarm 失败：", e.message);
  }
}

ensureAlarm(); // 面板一起来就确保提醒守护在跑
// 守护也可能被系统/杀软收掉：每分钟再看一眼，挂了就补，别让提醒悄悄停掉
setInterval(ensureAlarm, 60_000).unref();

/* 剪贴板捕获器：以前靠平台 automation 每轮调 clip.mjs ensure；独立版由面板自己拉。
   只负责启动采集，不负责解析；解析由 clip-worker 即时消费 queue.jsonl。 */
function ensureClipCapture() {
  try {
    const child = spawn(process.execPath, [CLIP, "ensure"], {
      cwd: WORKSPACE,
      stdio: "ignore",
      windowsHide: true,
    });
    child.on("error", () => {});
    child.unref();
  } catch {}
}
ensureClipCapture();
// 捕获器偶尔会被系统/杀软结束；每分钟自愈一次，别等 5 分钟后才发现剪贴板没在听
setInterval(ensureClipCapture, 60_000).unref();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");

  if (url.pathname === "/") {
    // 每次现读：改完 assets/app 刷新就能看到，不用重启面板
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(readFileSync(join(APP_DIR, "index.html"), "utf8"));
    return;
  }

  if (STATIC[url.pathname]) {
    const [file, type] = STATIC[url.pathname];
    try {
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(readFileSync(join(APP_DIR, file), "utf8"));
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
    }
    return;
  }

  if (url.pathname === "/api/tasks") {
    try {
      const cached = readSteps();
      let list = await listTasks();
      // 已完成的子任务不进主窗口（P1-1），但父卡的「子任务 N/M」要靠它算。
      // 判据必须是「列表里的顶层任务」，不能从「列表里的子任务」反推父任务：
      // 子任务全部做完的那一刻，列表里一条子任务都不剩，父集合就成了空的，
      // 父卡上的进度会整块消失 —— 而那正是最该显示 4/4 的时候。
      try {
        const parentIds = new Set(list.filter((t) => !t.parent_id).map((t) => t.id));
        if (parentIds.size) {
          const doneKids = (await listAllTasks()).filter(
            (t) => t.status === "done" && t.parent_id && parentIds.has(t.parent_id)
          );
          list = list.concat(doneKids);
        }
      } catch {
        /* 捞不到就算，主列表照常显示 */
      }
      const tasks = list.map((t) => {
        // 库里有的以库为准；库里没有才看本地缓存（兼容加列之前的数据）
        if (Array.isArray(t.steps) && t.steps.length) return t;
        const s = cached[t.id];
        return s ? { ...t, steps: s.steps, steps_at: s.at, steps_src: "local" } : t;
      });
      json(res, { ok: true, tasks, now: Date.now() });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 500);
    }
    return;
  }

  if (url.pathname === "/api/done") {
    try {
      const tasks = await listDoneTasks();
      const extra = await syncConfDoneExtras();
      const all = [...tasks, ...extra].sort((a, b) => {
        const am = Date.parse(a.done_at || a.updated_at || a.createdAt || "");
        const bm = Date.parse(b.done_at || b.updated_at || b.createdAt || "");
        return (Number.isFinite(bm) ? bm : 0) - (Number.isFinite(am) ? am : 0);
      });
      json(res, { ok: true, tasks: all, now: Date.now(), hasDoneAt: all.some((t) => !!t.done_at) });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 500);
    }
    return;
  }

  if (url.pathname === "/api/steps" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const { id, force } = body;
    if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);

    const cache = readSteps();
    if (!force) {
      const dbHit = (await listAllTasks()).find((t) => t.id === id);
      if (dbHit && Array.isArray(dbHit.steps) && dbHit.steps.length) {
        return json(res, { ok: true, steps: dbHit.steps, cached: true, where: "db" });
      }
      if (cache[id]?.steps?.length) {
        return json(res, { ok: true, steps: cache[id].steps, cached: true, where: "local" });
      }
    }

    let task;
    try {
      task = (await listAllTasks()).find((t) => t.id === id);
    } catch (e) {
      return json(res, { ok: false, message: "读取任务失败：" + e.message }, 500);
    }
    if (!task) return json(res, { ok: false, message: "找不到这条任务" }, 404);

    try {
      const r = await makeSteps(task);

      // 先写库（跨设备可见）；表里还没加 steps 列时退回本地缓存，功能不中断
      const tmpFile = join(WORKSPACE, "ddl-guard", "data", ".steps-tmp.json");
      let stored = "local";
      try {
        mkdirSync(dirname(tmpFile), { recursive: true });
        writeFileSync(tmpFile, JSON.stringify({ steps: r.steps }), "utf8");
        const saved = await runTasks(["steps", id, "--file", tmpFile]);
        if (saved.ok) stored = "db";
      } catch {
        /* 落库失败就用本地 */
      }

      if (stored === "local") {
        cache[id] = { steps: r.steps, at: new Date().toISOString(), ms: r.ms };
        writeSteps(cache);
      } else {
        delete cache[id];
        writeSteps(cache);
      }
      json(res, { ok: true, steps: r.steps, ms: r.ms, where: stored });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 502);
    }
    return;
  }

  if (url.pathname === "/api/subtasks" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const { id, force } = body;
    if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);

    let all = [];
    try {
      all = await listAllTasks();
    } catch (e) {
      return json(res, { ok: false, message: "读取任务失败：" + e.message }, 500);
    }
    const task = all.find((t) => t.id === id);
    if (!task) return json(res, { ok: false, message: "找不到这条任务" }, 404);
    if (!task.due_at) return json(res, { ok: false, message: "这条没有截止时间，排不了" }, 400);

    const alive = all.filter((t) => t.parent_id === id && t.status !== "done");
    if (alive.length && !force) {
      return json(res, { ok: true, cached: true, subtasks: alive.map((t) => t.title) });
    }

    try {
      const r = await makeSubtasks(task);
      mkdirSync(dirname(SPLIT_TMP), { recursive: true });
      writeFileSync(SPLIT_TMP, JSON.stringify({ subtasks: r.subtasks }), "utf8");
      const saved = await runTasks([
        "subtasks",
        "--parent",
        id,
        "--file",
        SPLIT_TMP,
        ...(force ? ["--force"] : []),
      ]);
      if (!saved.ok) return json(res, { ok: false, message: saved.message }, 502);
      json(res, {
        ok: true,
        subtasks: r.subtasks.map((s) => s.title),
        ms: r.ms,
        redo: !!force,
      });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 502);
    }
    return;
  }

  if (url.pathname === "/api/habit" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const title = String(body.title || "").trim();
    if (!title) return json(res, { ok: false, message: "周期性任务得有个名字" }, 400);
    const tmp = join(WORKSPACE, "ddl-guard", "data", ".habit-tmp.json");
    mkdirSync(dirname(tmp), { recursive: true });
    writeFileSync(
      tmp,
      JSON.stringify({
        title,
        time: String(body.time || "21:30"),
        // daily / weekly / weekly:1~7 都原样交给 tasks.mjs 校验，这里不再截断
        repeat: String(body.repeat || "daily"),
      }),
      "utf8"
    );
    const r = await runTasks(["habit", "--file", tmp]);
    return json(res, r.ok ? { ok: true, message: r.message } : { ok: false, message: r.message }, r.ok ? 200 : 502);
  }

  // 手动记一件事：不进剪贴板队列，直接当一条待办入库
  if (url.pathname === "/api/task" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const say = String(body.say || "").trim();
    const fromClipboard = body.clipboard === true;
    const sourceApp = fromClipboard
      ? String(body.source_app || "剪贴板").trim().slice(0, 40)
      : "手动";
    const sourceWindow = fromClipboard && body.source_window
      ? String(body.source_window).trim().slice(0, 120)
      : null;
    if (fromClipboard) {
      const verdict = classifyClipboard(say, { srcApp: sourceApp, srcWindow: sourceWindow });
      if (!verdict.ok) {
        return json(res, { ok: true, skipped: true, reason: verdict.reason }, 200);
      }
      // 同一段原文复制两次：模型可能给出不同标题（“提交…” / “发…”），
      // 但 source_text 是同一段。按原文去重，不能只靠标题拼出来的 source_hash。
      const norm = String(say).replace(/\s+/g, " ").trim();
      if (norm) {
        let existing = [];
        try {
          existing = await listAllTasks();
        } catch {}
        const dup = existing.find(
          (r) =>
            r &&
            ["pending", "snoozed"].includes(r.status) &&
            String(r.source_text || "").replace(/\s+/g, " ").trim() === norm
        );
        if (dup) {
          return json(
            res,
            { ok: true, skipped: true, reason: "duplicate", taskId: dup.id, title: dup.title },
            200
          );
        }
      }
    }
    let title = String(body.title || "").trim();
    let action = String(body.action || "").trim() || null;
    let dueAt = body.due_at || null;
    let checks = cleanChecks(body.checks);
    // 前端预览解析出来的温和提醒（相对量或绝对时刻），优先于服务端再解析
    let remindOffsetIn =
      Number(body.remind_offset_minutes) > 0 ? Math.round(Number(body.remind_offset_minutes)) : null;
    const remindAtIn = typeof body.remind_at === "string" && body.remind_at ? body.remind_at : null;
    let chaseMinutes =
      body.chase_minutes != null && Number.isFinite(Number(body.chase_minutes)) && Number(body.chase_minutes) > 0
        ? Math.round(Number(body.chase_minutes))
        : null;
    // 前端只发原句时，标题/说明/核对项/截止都由后端解析：标题不能是用户打的那一整句，
    // 时间也不能让浏览器自己猜（只认整点半点，会说「七点四十五」就错成 23:59）。
    let pr = null; // 解析结果要留到建完之后（温和提醒得落成一个真节点）
    if (!title && say) {
      pr = await sayToTask(say);
      title = pr.title;
      action = action || pr.action;
      if (!dueAt) dueAt = pr.due_at;
      if (!chaseMinutes && pr.chase_minutes) chaseMinutes = pr.chase_minutes;
      if (!checks.length) checks = pr.checks;
    }
    // 本地检测器免费：模型这次没给的（追杀 / 提醒 / 核对），用规则从原话里补。
    // 用户那句话里说了却因为模型抖动丢掉，是最难解释的一种「没反应」。
    if (say) {
      if (!chaseMinutes) {
        const lc = detectChaseMinutes(say);
        if (lc) chaseMinutes = lc;
      }
      if (!remindAtIn && !remindOffsetIn) {
        const lr = detectRemindOffset(say);
        if (lr) remindOffsetIn = lr;
      }
      if (!checks.length) {
        const lk = detectChecks(say);
        if (lk.length) checks = lk;
      }
    }
    if (!title) return json(res, { ok: false, message: "得写清楚要做什么" }, 400);

    // 建的时候就把体量判好：卡片一出现主按钮就该是对的，不能让用户猜。
    // 模型这一步慢（1~3 秒），但加任务是低频操作，等这一下换来的是之后不用再点。
    let shape = null;
    let why = null;
    try {
      // 模型判体量最多等 2.5 秒：再慢就用规则兜底（tasks.mjs 的 guessShape）。
      // 加一条任务干等十几秒，用户会以为没点上，一刷新就把请求掐断。
      let timer;
      const slow = new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error("模型超时")), 2500);
      });
      try {
        const s = await Promise.race([makeShape({ title, action, due_at: dueAt }), slow]);
        shape = s.shape;
        why = s.why;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // 模型挂了/超时：交给 tasks.mjs 的规则兜底（normalize 里会补上）
    }

    const tmp = join(WORKSPACE, "ddl-guard", "data", ".task-tmp.json");
    mkdirSync(dirname(tmp), { recursive: true });
    writeFileSync(
      tmp,
      JSON.stringify({
        tasks: [
          {
            title,
            action,
            due_text: null,
            due_at: dueAt,
            confidence: 1,
            source_app: sourceApp,
            source_window: sourceWindow,
            // 手动新建每次都是新的一条：库里 source_hash 有唯一索引，
            // 不给它一个唯一值的话，同名任务（哪怕那条已经完成/删掉）会被
            // 「忽略重复」悄悄吞掉 —— 用户看到「记下了」，刷新就没了。
            // 剪贴板来的反过来：用内容 hash 去重，同一条消息复制两次不要建两条。
            ...(fromClipboard ? {} : { source_hash: "manual:" + randomUUID() }),
            // 用户手动打的那句话就是这条的原文：详情里「显示原文」靠它
            source_text: say || null,
            ...(shape ? { shape } : {}),
            // 用户那句话里说了「提前两小时追杀我」→ 这条的追杀时刻就是单条设定，优先于全局默认
            ...(chaseMinutes ? { chase_minutes: chaseMinutes } : {}),
          },
        ],
      }),
      "utf8"
    );
    const r = await runTasks(["save", "--file", tmp]);
    // exit 0 也可能是「一条都没写进去」（去重跳过 / 护栏拦下）。
    // 这种情况必须当失败告诉用户，否则界面显示「记下了」、刷新就没了。
    if (r.ok && /已保存 0 条/.test(r.message)) {
      return json(res, { ok: false, message: "没存进去：" + (r.message.split("\n").slice(1).join(" ") || "库里已有同一条") }, 409);
    }
    const created = (String(r.message || "").match(/\bid=([0-9a-f-]{36})/) || [])[1] || null;
    if (r.ok && created && checks.length) {
      try {
        const m = readChecks();
        m[created] = checks;
        writeChecks(m);
      } catch {
        // 核对项没存上也别影响建任务本身
      }
    }
    // 用户那句话里说了「提前两小时提醒我 / 今晚八点叫我」→ 真落成这条的一个提醒节点。
    // 解析出来却不落库，等于用户说了没人听见 —— 这是「温和提醒设置」长期形同虚设的原因。
    // 任何一步失败都不影响建条本身，只是这条没有那个自定义提醒。
    let remindAt = null;
    if (r.ok && created && (pr || remindAtIn || remindOffsetIn)) {
      try {
        if (remindAtIn) remindAt = remindAtIn;
        else if (remindOffsetIn && dueAt) {
          const dms0 = Date.parse(dueAt);
          if (Number.isFinite(dms0)) remindAt = new Date(dms0 - remindOffsetIn * 60000).toISOString();
        } else if (pr && pr.remind_at) remindAt = pr.remind_at;
        else if (pr && pr.remind_offset_minutes && dueAt) {
          const dms = Date.parse(dueAt);
          if (Number.isFinite(dms)) {
            remindAt = new Date(dms - pr.remind_offset_minutes * 60000).toISOString();
          }
        }
        if (remindAt && Date.parse(remindAt) > Date.now() + 60e3) {
          const rr = await runTasks(["remind", created, "--at", remindAt]);
          if (!rr.ok) remindAt = null;
        } else {
          remindAt = null; // 推算出来的时刻已经过去，就别建一个马上响的提醒
        }
      } catch {
        remindAt = null;
      }
    }
    return json(
      res,
      r.ok
        ? { ok: true, message: r.message, shape, why, created, title, action, due_at: dueAt, checks, remind_at: remindAt }
        : { ok: false, message: r.message },
      r.ok ? 200 : 502
    );
  }

  // 提醒时间：用户自己加 / 删，或者关掉自动倒排。
  // 判断和写入都在 tasks.mjs 里，这边只做转发（面板不碰业务逻辑）
  if (url.pathname === "/api/remind") {
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const id = String(body.id || "");
      if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);
      const params = [];
      if (body.at) {
        params.push("--at", String(body.at));
        if (body.label) params.push("--label", String(body.label));
      } else if (body.add) {
        params.push("--add", String(body.add));
        if (body.label) params.push("--label", String(body.label));
      }
      if (body.del) params.push("--del", String(body.del));
      if (body.nodeOff) params.push("--node-off", String(body.nodeOff));
      if (body.nodeOn) params.push("--node-on", String(body.nodeOn));
      if (typeof body.muteAll === "boolean") params.push("--mute", body.muteAll ? "on" : "off");
      if (typeof body.auto === "boolean") params.push("--auto", body.auto ? "on" : "off");
      if (body.reset) params.push("--reset");
      const r = await runTasks(["remind", id, ...params]);
      if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      try {
        return json(res, { ok: true, ...JSON.parse(r.message) });
      } catch {
        return json(res, { ok: true, message: r.message });
      }
    }
    const id = String(url.searchParams.get("id") || "");
    if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);
    const r = await runTasks(["remind", id]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      return json(res, { ok: true, ...JSON.parse(r.message) });
    } catch {
      return json(res, { ok: false, message: r.message }, 502);
    }
  }

  // 单条任务的追杀时刻：详情页那个模块用。
  // 自己设过（custom）的优先于设置里的全局默认；reset 恢复跟随全局，off 这条不弹。
  if (url.pathname === "/api/chase") {
    const qid = String(url.searchParams.get("id") || "").trim();
    if (req.method === "GET") {
      if (!qid) return json(res, { ok: false, message: "缺少 id" }, 400);
      const r = await runTasks(["chase", qid]);
      if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      try {
        return json(res, { ok: true, ...JSON.parse(r.message) });
      } catch {
        return json(res, { ok: false, message: r.message }, 502);
      }
    }
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const tid = String(body.id || qid || "").trim();
    if (!tid) return json(res, { ok: false, message: "缺少 id" }, 400);
    const params = [];
    if (body.reset) params.push("--reset");
    else if (body.off) params.push("--off");
    else if (body.minutes != null) params.push("--minutes", String(Math.round(Number(body.minutes))));
    else if (body.at) params.push("--at", String(body.at));
    const r = await runTasks(["chase", tid, ...params]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      return json(res, { ok: true, ...JSON.parse(r.message) });
    } catch {
      return json(res, { ok: true, message: r.message });
    }
  }

  // 一句话时间：全站唯一一份解析（前端边打边问这里，不在浏览器里各写一套正则）
  // 一句话 -> 标题 / 说明 / 截止。加一条弹窗边打字边预览就走这里。
  if (url.pathname === "/api/parse" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const say = String(body.say || "").trim().slice(0, 500);
    if (!say) return json(res, { ok: false, message: "先写一句" }, 400);
    const r = await sayToTask(say);
    return json(res, { ok: true, ...r });
  }

  // 提交前核对：GET 一次带走全部（前端 hydrate 时合并到任务上）；POST 覆盖某一条
  if (url.pathname === "/api/checks") {
    if (req.method === "GET") {
      return json(res, { ok: true, checks: readChecks() });
    }
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const id = String(body.id || "").trim();
      if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);
      const list = cleanChecks(body.checks);
      const m = readChecks();
      if (list.length) m[id] = list;
      else delete m[id];
      writeChecks(m);
      return json(res, { ok: true, checks: list });
    }
  }

  // GET  ?raw=周五晚上七点半&mode=due|remind|chase&anchor_ms=...&ai=1
  // POST { raw, mode, anchor_ms, ai }
  // ai=1 时先问统一理解引擎（带本校校历，和「复制即生成」同一份规则），本地 parseWhen 只兜底
  if (url.pathname === "/api/when") {
    let body = {};
    if (req.method === "POST") {
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
    }
    const q = url.searchParams;
    const raw = String(body.raw !== undefined ? body.raw : q.get("raw") || "");
    const mode = String(body.mode || q.get("mode") || "due");
    const anchorMs = Number(body.anchor_ms || q.get("anchor_ms") || 0) || 0;
    const wantAi = body.ai === true || q.get("ai") === "1";
    const nowMs = Date.now();
    const local = parseWhen(raw, { mode: mode === "due" ? "due" : "remind", anchorMs, nowMs });
    if (!wantAi) return json(res, { ...local, now: nowMs });

    let w = local;
    try {
      const u = await understand(raw, {
        want: [mode === "due" ? "due" : "remind"],
        nowMs,
        anchorMs,
        timeoutMs: 15000,
      });
      let ms = NaN;
      let kind = "abs";
      if (mode !== "due" && u.remind_offset_minutes) {
        if (anchorMs) {
          ms = anchorMs - u.remind_offset_minutes * 60000;
          kind = "off";
        }
      } else {
        const at = mode === "due" ? u.due_at : u.remind_at;
        if (at) ms = Date.parse(at);
      }
      if (Number.isFinite(ms)) {
        const offMin = kind === "off" ? Math.round((ms - anchorMs) / 60000) : 0;
        w = {
          ok: true,
          kind,
          offMin,
          anchorMs: kind === "off" ? anchorMs : undefined,
          ms,
          at: new Date(ms).toISOString(),
          text: whenText(ms, nowMs),
          past: ms <= nowMs,
          phrase: raw,
          due_text: u.due_text || null,
          by_model: true,
        };
      }
    } catch {
      // 模型没答上来就用本地那份
    }
    return json(res, { ...w, now: nowMs });
  }

  // 手动输入的统一理解：{ text, want:[due|remind|chase|checks|task], anchor_ms }
  if (url.pathname === "/api/understand" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const text = String(body.text || "").trim().slice(0, 600);
    if (!text) return json(res, { ok: false, message: "先说一句" }, 400);
    const want = (Array.isArray(body.want) && body.want.length ? body.want : ["task"]).map(String);
    const anchorMs = Number(body.anchor_ms || 0) || 0;
    try {
      const u = await understand(text, { want, anchorMs, nowMs: Date.now(), timeoutMs: 20000 });
      return json(res, u);
    } catch (e) {
      return json(res, { ok: false, message: String((e && e.message) || e) });
    }
  }

  // 自动提醒的默认节点：看 / 改。改完 tasks.mjs 会立刻重排所有未完成任务
  if (url.pathname === "/api/prefs") {
    if (req.method === "GET") {
      const r = await runTasks(["prefs"]);
      if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      try {
        return json(res, { ok: true, ...JSON.parse(r.message) });
      } catch {
        return json(res, { ok: false, message: r.message }, 400);
      }
    }
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const args = ["prefs"];
      if (body.reset) {
        args.push("--reset");
      } else if (Array.isArray(body.offsets)) {
        if (!body.offsets.length) return json(res, { ok: false, message: "至少留一个提醒节点" }, 400);
        args.push("--set", body.offsets.join(","));
      } else {
        return json(res, { ok: false, message: "没说要改成什么" }, 400);
      }
      const r = await runTasks(args);
      if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      try {
        return json(res, { ok: true, ...JSON.parse(r.message) });
      } catch {
        return json(res, { ok: true, message: r.message });
      }
    }
  }

  // 改内容 / 改截止时间：小任务和顶层任务都走这里，判定和提醒重排都在 tasks.mjs
  if (url.pathname === "/api/edit" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const id = String(body.id || "");
    if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);
    const params = [];
    if (typeof body.title === "string") params.push("--title", body.title);
    if (typeof body.action === "string") params.push("--action", body.action);
    if (body.due_at === null) params.push("--due-clear");
    else if (typeof body.due_at === "string" && body.due_at) params.push("--due", body.due_at);
    // 追杀时刻：传总分钟数（截止前多少分钟），tasks.mjs 负责按 DDL 重算绝对时刻
    if (body.chase_minutes !== undefined && body.chase_minutes !== null) {
      const m = Math.round(Number(body.chase_minutes));
      if (!Number.isFinite(m) || m <= 0) return json(res, { ok: false, message: "追杀时刻不合法" }, 400);
      params.push("--chase", String(m));
    }
    // 周期任务的强提醒已取消，/api/edit 不再接受 repeat_chase
    if (!params.length) return json(res, { ok: false, message: "没有要改的东西" }, 400);
    const r = await runTasks(["edit", id, ...params]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      return json(res, { ok: true, ...JSON.parse(r.message) });
    } catch {
      return json(res, { ok: true, message: r.message });
    }
  }

  if (url.pathname === "/api/undone" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const id = String(body.id || "");
    if (!id) return json(res, { ok: false, message: "缺少 id" }, 400);
    const r = await runTasks(["undone", id]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    return json(res, { ok: true, message: r.message });
  }

  // 勿扰：查询 / 开启 / 结束都转给 tasks.mjs（判定和落盘在那边，面板只转接）
  if (url.pathname === "/api/dnd") {
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const params = body.off ? ["--off"] : ["--minutes", String(body.minutes || 180)];
      const r = await runTasks(["dnd", ...params]);
      if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      try {
        return json(res, JSON.parse(r.message));
      } catch {
        return json(res, { ok: true });
      }
    }
    const r = await runTasks(["dnd"]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      return json(res, JSON.parse(r.message));
    } catch {
      return json(res, { ok: true });
    }
  }

  // 清空回收站：永久删掉 status=dropped 的任务 + 备忘的回收站
  if (url.pathname === "/api/purge-trash" && req.method === "POST") {
    const r = await runTasks(["purge-trash"]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    const keepRemoved = readKeepTrash().length;
    writeKeepTrash([]);
    try {
      const out = JSON.parse(r.message);
      return json(res, { ok: true, removed: (out.removed || 0) + keepRemoved, keepRemoved });
    } catch {
      return json(res, { ok: true, removed: keepRemoved, keepRemoved });
    }
  }

  // 一键清除：把「已完成」整批删掉，转给 tasks.mjs（本地库/云库两条路都在那边处理）
  if (url.pathname === "/api/purge-done" && req.method === "POST") {
    const r = await runTasks(["purge-done"]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    writeDoneExtra([]);
    try {
      return json(res, JSON.parse(r.message));
    } catch {
      return json(res, { ok: true });
    }
  }

  // 一键清除：把「已逾期」整批删掉（判据在 tasks.mjs 里，和面板显示一致）
  if (url.pathname === "/api/purge-overdue" && req.method === "POST") {
    const r = await runTasks(["purge-overdue"]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      return json(res, JSON.parse(r.message));
    } catch {
      return json(res, { ok: true });
    }
  }

  if (url.pathname === "/api/settings") {
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      if (typeof body.capture === "boolean") {
        runClip(["set", "capture", body.capture ? "true" : "false"]);
      }
      if (body.intervalMinutes) {
        runClip(["set", "intervalMinutes", String(body.intervalMinutes)]);
      }
      // 追杀时刻的全局默认：改完让 tasks.mjs 顺手把「没单独设过」的任务重新对齐一遍
      if (body.chase && typeof body.chase === "object") {
        const params = [];
        if (body.chase.minutes != null) params.push("--minutes", String(Math.round(Number(body.chase.minutes))));
        if (body.chase.enabled === false) params.push("--off");
        if (body.chase.enabled === true) params.push("--on");
        if (params.length) {
          const r = await runTasks(["chase-default", ...params]);
          if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
        }
      }
      // 盘点时间：22:00 可改，tasks.mjs digest 会读它
      if (typeof body.digestAt === "string" && /^\d{1,2}:\d{2}$/.test(body.digestAt)) {
        writeSettingsRaw({ digestAt: body.digestAt });
      }
      // 自动提醒：开关 + 四档；写进 settings.json 后让 tasks.mjs 重排所有未完成任务
      let autoChanged = false;
      if (typeof body.autoRemind === "boolean") {
        writeSettingsRaw({ autoRemind: body.autoRemind });
        autoChanged = true;
      }
      if (Array.isArray(body.autoTiers)) {
        writeSettingsRaw({ autoTiers: body.autoTiers });
        autoChanged = true;
      }
      if (autoChanged) {
        const r = await runTasks(["prefs", "--replan"]);
        if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
      }
      return json(res, {
        ok: true,
        ...readSettings(),
        digestAt: readSettingsRaw().digestAt || "22:00",
        chase: readChaseDefaults(),
        ...autoSettingsView(),
      });
    }
    return json(res, {
      ok: true,
      ...readSettings(),
      digestAt: readSettingsRaw().digestAt || "22:00",
      chase: readChaseDefaults(),
      ...autoSettingsView(),
    });
  }

  // 「待确认」：列表 / 追加一条 / 更新一条（状态、交付字段）
  if (url.pathname === "/api/conf") {
    if (req.method === "GET") return json(res, { ok: true, items: readConf() });
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    // 有 id 没 title：更新已有记录（对方收到了 / 被退回了 / 交付字段）
    if (body.del !== undefined) {
      const items = readConf();
      const after = items.filter((x) => x && String(x.id) !== String(body.del));
      writeConf(after);
      await syncConfDoneExtras();
      return json(res, { ok: true, removed: items.length - after.length });
    }
    if (body.id && body.title === undefined) {
      const items = readConf();
      const i = items.findIndex((x) => x && x.id === body.id);
      if (i < 0) return json(res, { ok: false, message: "没找到这条" }, 404);
      for (const k of ["state", "to", "ch", "note", "shot", "shotSrc", "waited"]) {
        if (body[k] !== undefined) items[i][k] = body[k];
      }
      if (body.state === "ok") items[i].confirmedAt = new Date().toISOString();
      writeConf(items);
      if (body.state !== undefined) await syncConfDoneExtras();
      return json(res, { ok: true, item: items[i] });
    }
    const title = String(body.title || "").trim();
    if (!title) return json(res, { ok: false, message: "缺标题" }, 400);
    const items = readConf();
    const rec = {
      id: "c" + Date.now(),
      title,
      due: String(body.due || ""),
      taskId: body.taskId || null,
      note: String(body.note || ""),
      to: String(body.to || ""),
      ch: String(body.ch || ""),
      shot: String(body.shot || ""),
      shotSrc: String(body.shotSrc || ""),
      src: String(body.src || "手动记的"),
      doneAt: String(body.doneAt || "刚刚"),
      state: "wait",
      waited: 0,
      createdAt: new Date().toISOString(),
    };
    items.unshift(rec);
    writeConf(items);
    return json(res, { ok: true, item: rec });
  }

  // 「备忘」：只留记录，不进今天、不提醒。落 data/keep.json，刷新不丢。
  if (url.pathname === "/api/keep") {
    if (req.method === "GET") return json(res, { ok: true, items: readKeep() });
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    if (body.del !== undefined) {
      const before = readKeep();
      const item = before.find((x) => x && String(x.id) === String(body.del));
      const after = before.filter((x) => x && String(x.id) !== String(body.del));
      writeKeep(after);
      if (item) {
        const trash = readKeepTrash();
        trash.unshift({ ...item, deleted_at: new Date().toISOString() });
        writeKeepTrash(trash);
      }
      return json(res, { ok: true, removed: before.length - after.length });
    }
    if (body.restore !== undefined) {
      const trash = readKeepTrash();
      const item = trash.find((x) => x && String(x.id) === String(body.restore));
      if (!item) return json(res, { ok: false, message: "回收站里没找到这条备忘" }, 404);
      writeKeepTrash(trash.filter((x) => x && String(x.id) !== String(body.restore)));
      const items = readKeep();
      const { deleted_at, ...restored } = item;
      items.unshift(restored);
      writeKeep(items);
      return json(res, { ok: true, item: restored });
    }
    const title = String(body.title || "").trim();
    if (!title) return json(res, { ok: false, message: "缺标题" }, 400);
    const items = readKeep();
    const rec = {
      id: "k" + Date.now(),
      title: title.slice(0, 60),
      src: String(body.src || "手动记的").slice(0, 40),
      snip: String(body.snip || "").slice(0, 80),
      raw: String(body.raw || "").slice(0, 4000),
      at: Number(body.at) || Date.now(),
    };
    items.unshift(rec);
    writeKeep(items);
    return json(res, { ok: true, item: rec });
  }

  // 回收站：列出 status=dropped 的任务（软删后行还在库里，可以恢复）
  if (url.pathname === "/api/trash") {
    const r = await runTasks(["trash"]);
    if (!r.ok) return json(res, { ok: false, message: r.message }, 400);
    try {
      const tasks = JSON.parse(r.message);
      const keeps = readKeepTrash().map((k) => ({
        id: "keep:" + k.id,
        keep_id: k.id,
        kind: "keep",
        title: k.title || "（没有标题）",
        status: "dropped",
        due_at: null,
        parent_id: null,
        deleted_at: k.deleted_at || null,
      }));
      return json(res, { ok: true, tasks: [...tasks, ...keeps] });
    } catch {
      return json(res, { ok: false, message: "回收站数据解析失败" }, 502);
    }
  }

  if (url.pathname === "/api/action" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const { id, type, minutes } = body;
    if (!id || !type) return json(res, { ok: false, message: "缺少 id 或 type" }, 400);

    let result;
    if (type === "done") result = await runTasks(["done", id]);
    // 撤回完成：改回待办并重建计划，下一次巡检会立刻按新规则判定
    else if (type === "undone") result = await runTasks(["undone", id]);
    // 面板延后不做题，但和弹窗一样只延 15 分钟，并且会计入 snooze_count
    else if (type === "snooze") result = await runTasks(["snooze", id, "--minutes", String(minutes || 15)]);
    else if (type === "delete") result = await runTasks(["delete", id]);
    else if (type === "restore") result = await runTasks(["restore", id]);
    else result = { ok: false, message: `未知操作：${type}` };

    if (result && result.ok && type === "delete") {
      try {
        const m = readChecks();
        if (m[id]) {
          delete m[id];
          writeChecks(m);
        }
      } catch {}
    }

    json(res, result);
    return;
  }

  if (url.pathname === "/api/supervise" && req.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!id) {
      try {
        json(res, { ok: true, list: await listSupervisions() });
      } catch (e) {
        json(res, { ok: false, message: e.message }, 400);
      }
      return;
    }
    try {
      const st = await supervisionOf(id);
      json(res, { ok: true, ...st, extBase: extBase(), ...(await publicBase()) });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 400);
    }
    return;
  }

  if (url.pathname === "/api/supervise" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    if (!body.id) return json(res, { ok: false, message: "缺少任务 id" }, 400);
    try {
      if (body.cancel) {
        const r = await cancelSupervision(body.targetId || body.id);
        json(res, { ok: true, cancel: true, removed: r.removed });
        return;
      }
      // targetId：大任务里挑的某一段；没给就盯整件事
      const r = await createSupervision({
        taskId: body.targetId || body.id,
        name: body.name || "",
        email: body.email || "",
      });
      const pb = await publicBase();
      const ext = extBase();
      json(res, { ...r, ...pb, extBase: ext, url: ext ? `${ext}/#t=${r.token}` : pb.base + r.path });
    } catch (e) {
      json(res, { ok: false, message: e.message }, 400);
    }
    return;
  }

  if (url.pathname === "/api/tunnel") {
    return json(res, { ...(await publicBase()), extBase: extBase(), local: `http://127.0.0.1:${PUB_PORT}` });
  }

  res.writeHead(404);
  res.end();
});

/* ---------------- 只读公网口：只认 /s/<token>，别的一律 404 ---------------- */

const pubServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    return res.end("ok");
  }
  const m = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,32})\/?$/);
  if (!m) {
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e0e10;color:#8d8d96;font:15px/1.8 system-ui">这个链接不完整或已经失效。</body>');
  }
  try {
    const view = await viewByToken(m[1]);
    if (!view) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e0e10;color:#8d8d96;font:15px/1.8 system-ui">这个监督请求已经取消了。</body>');
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(renderPage(view));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("服务器暂时打不开这个页面：" + e.message);
  }
});

pubServer.on("error", (e) => {
  if (e && e.code === "EADDRINUSE") return; // 另一个面板实例已经占着这个口，不影响主面板
  console.error("监督页端口出错：", e && e.message);
});

// 绑 0.0.0.0 而不是 127.0.0.1：监督人可能就是隔壁床的室友，同一个 WiFi 直接连。
// 这个口是只读的，且必须带 72 位随机 token 才能看到内容，/health 只回 "ok"。
pubServer.listen(PUB_PORT, "0.0.0.0", () => {
  const ip = lanIPv4();
  console.log(`监督页只读口已启动：http://127.0.0.1:${PUB_PORT}/s/<token>`);
  if (ip) console.log(`局域网内可用：http://${ip}:${PUB_PORT}/s/<token>`);
});

function findEdge() {
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean);
  for (const root of roots) {
    const p = join(root, "Microsoft", "Edge", "Application", "msedge.exe");
    if (existsSync(p)) return p;
  }
  return null;
}

function openPanel(url) {
  const edge = findEdge();
  if (edge) {
    // 面板按全屏工作区打开；Edge 会记住上次窗口状态，不显式 maximized 时会还原成小窗
    spawn(edge, ["--start-maximized", "--new-window", url], {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
    }).unref();
  } else {
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true, windowsHide: true }).unref();
  }
}

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.log("面板已经在运行，直接把窗口调出来。");
    if (!noOpen) openPanel(`http://127.0.0.1:${PORT}`);
    setTimeout(() => process.exit(0), 400);
    return;
  }
  console.error("启动失败：", e.message);
  process.exit(1);
});

// 已经有一个面板在跑（双击了两次启动脚本）：安静退出，别留一个占着内存却没用的幽灵进程
server.on("error", (e) => {
  if (e && e.code === "EADDRINUSE") {
    console.log(`端口 ${PORT} 已经有面板在跑了，这个不用再开。`);
    process.exit(0);
  }
  console.error("服务出错：", e && e.message);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`面板已启动：${url}`);
  console.log("关掉这个窗口就停止服务（Ctrl+C）。");
  try {
    startClipWorker({ port: PORT, intervalMs: 600 });
  } catch (e) {
    console.error("剪贴板 worker 启动失败：", e.message);
  }
  if (!noOpen) openPanel(url);
});

process.on("SIGINT", () => process.exit(0));
