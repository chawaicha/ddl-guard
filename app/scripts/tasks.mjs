#!/usr/bin/env node
/**
 * DDL Guard 任务库工具
 *
 * 职责边界：只做「存取 + 确定性规则」，不做任何模型调用。
 * 模型抽取在 Skill/Agent 里完成，这里只负责：
 *   - 字段兜底清洗
 *   - 过期护栏（早于 now-12h 的历史通知直接丢）
 *   - 生成多段提醒计划
 *   - 去重（原文+标题的指纹）
 *
 * 用法：
 *   node tasks.mjs save --file batch.json
 *   node tasks.mjs save --file batch.json --dry
 *   node tasks.mjs list [--limit 20]
 *   node tasks.mjs delete <id>
 */

import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

// 提醒时刻的纯计算搬去了 plan.mjs（零 I/O、能单测）。这里把它们引回来，
// 并且把「当前策略」现拼成 ctx 注入进去 —— 以前是读模块级常量，
// 用户改了设置得等下次启动才生效；现在每次现拼，改完立刻生效。
import * as pure from "./plan.mjs";
import { parseWhen, whenText, WHEN_HELP, WHEN_HELP_REMIND } from "./when.mjs";

const {
  TZ_OFFSET_MS,
  bjParts, bjTime, bjHm, bjDow, fmtLocal, toIso, parseUserTime,
  normalizeOffsets, nearNodeOf,
  parseRepeat, repeatText, periodKey,
  MUTED_KIND, MUTED_AT, SHAPE_KIND, SHAPE_AT, SUPERVISE_KIND, SUPERVISE_AT,
  PROMISE_KIND, FINAL_KIND, SHAPES,
  OFFSET_MIN, OFFSET_MAX, OFFSET_MAX_COUNT,
  planMeta, isReminder, isPromised, superviseOf, withShape, shapeOf, shapeNode, pickShape,
  silentPlan, snoozeTarget, guessShape,
  buildRemindPlanV2, CHASE_KIND, chaseMinutesOf, chaseNodeOf, chaseAtMs, chaseDeadlineMs,
  chaseHit, chaseText, chaseLabel, rearmChase, setChaseMinutes, chaseInfo, suppressPlan, withManualNode,
  nextRemindNode, CHASE_MIN_MINUTES, CHASE_MAX_MINUTES, CHASE_GRACE_MS,
} = pure;

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const LOCAL_DIR = join(WORKSPACE, "ddl-guard", "data");
const LOCAL_FILE = join(LOCAL_DIR, "tasks.jsonl");

// 提醒节点与护栏是「策略」，不是代码：住在 app/references/reminder-nodes.json。
// 改节奏 = 改那个 json，不动这里。文件缺失时用下面的默认值兜底，保证脚本不崩。
const POLICY_PATH = join(HERE, "..", "references", "reminder-nodes.json");
const POLICY_DEFAULT = {
  nodes: [
    { days: 7, kind: "7d", label: "一周前" },
    { days: 3, kind: "3d", label: "三天前" },
    { days: 1, kind: "1d", label: "一天前" },
  ],
  remindHour: 16,
  remindMinute: 30,
  urgentHours: 1,
  graceHours: 6,
  graceDelayMinutes: 5,
  maxPastHours: 12,
};
const POLICY = (() => {
  try {
    const raw = readFileSync(POLICY_PATH, "utf8").replace(/^\uFEFF/, "");
    return { ...POLICY_DEFAULT, ...JSON.parse(raw) };
  } catch {
    return POLICY_DEFAULT;
  }
})();

const MAX_PAST_HOURS = POLICY.maxPastHours; // 超过这么久前截止的，判定为历史通知
const REMIND_NODES = POLICY.nodes;
const REMIND_HOUR = POLICY.remindHour;
const REMIND_MINUTE = POLICY.remindMinute;
// 节点刚错过不久，补发一次：拿到消息时 16:30 刚过 51 分钟，不该白白丢掉这次提醒
const GRACE_HOURS = POLICY.graceHours;
const GRACE_DELAY_MS = POLICY.graceDelayMinutes * 60e3; // 补发时刻 = 现在 + N 分钟
const MAX_SNOOZE = 2; // 延后最多两次，第三次只留「现在就去做」

/* ---------------- 自动提醒的默认节点（用户可以自己改） ----------------
 *
 * 节点 = 距截止还有多久提醒你，单位分钟，从 DDL 往前倒排。
 * 三层取值，越靠前越优先：
 *   1. 用户在面板「设置 → 自动提醒」里设的 → data/settings.json 的 remindOffsets
 *   2. 策略文件 references/reminder-nodes.json 的 nearNodes（出厂默认 1 小时 / 半小时）
 *   3. 下面的兜底（策略文件丢了也不至于没提醒）
 */
const SETTINGS_PATH = join(LOCAL_DIR, "settings.json");
const DEFAULT_NEAR_NODES = [
  { minutes: 60, kind: "1h", label: "1 小时后截止" },
  { minutes: 30, kind: "30m", label: "半小时后截止" },
];

/* normalizeOffsets / nearNodeOf 已搬去 plan.mjs（纯计算，可单测） */

/** 用户设过没有？设过返回分钟数组，没设过（或文件坏了）返回 null */
function readPrefsOffsets() {
  try {
    const s = JSON.parse(readFileSync(SETTINGS_PATH, "utf8").replace(/^\uFEFF/, ""));
    if (s && Array.isArray(s.remindOffsets)) {
      const clean = normalizeOffsets(s.remindOffsets);
      if (clean.length) return clean;
    }
  } catch {
    /* 没设过 / 还没这个文件 */
  }
  return null;
}

/** 写偏好。传 null = 删掉这项，回到出厂默认 */
function writePrefsOffsets(offsets) {
  let s = {};
  try {
    s = JSON.parse(readFileSync(SETTINGS_PATH, "utf8").replace(/^\uFEFF/, "")) || {};
  } catch {
    s = {};
  }
  if (offsets && offsets.length) s.remindOffsets = offsets;
  else delete s.remindOffsets;
  mkdirSync(LOCAL_DIR, { recursive: true });
  writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2), "utf8");
}

function resolveNearNodes() {
  const prefs = readPrefsOffsets();
  if (prefs) return prefs.map(nearNodeOf);
  const fromPolicy = Array.isArray(POLICY.nearNodes) ? POLICY.nearNodes : [];
  return fromPolicy.length ? fromPolicy : DEFAULT_NEAR_NODES;
}

/* ---- 追杀时刻的全局默认 ----
 * 设置页改的是这里的值，作用到所有没单独设过的任务；
 * 任务自己设过（remind_plan 里 chase 节点带 custom）的，永远优先。
 */
const CHASE_FALLBACK_MINUTES = 60;

function readSettingsJson() {
  try {
    return JSON.parse(readFileSync(SETTINGS_PATH, "utf8").replace(/^\uFEFF/, "")) || {};
  } catch {
    return {};
  }
}

/** 设置页的自动提醒：开关 + 四档（数字/单位/天档那天的时刻） */
function readAutoSettings() {
  const s = readSettingsJson();
  const tiers = pure.normalizeAutoTiers(s.autoTiers);
  return {
    autoRemind: s.autoRemind !== false,
    autoTiers: tiers.length ? tiers : pure.DEFAULT_AUTO_TIERS,
  };
}

/** 当前全局默认：{ enabled, minutes, isDefault } */
function chaseDefaults() {
  const s = readSettingsJson();
  const c = s && s.chase && typeof s.chase === "object" ? s.chase : null;
  const enabled = !c || c.enabled !== false;
  let minutes = c ? Math.round(Number(c.minutes)) : NaN;
  if (!Number.isFinite(minutes)) minutes = CHASE_FALLBACK_MINUTES;
  minutes = Math.min(CHASE_MAX_MINUTES, Math.max(CHASE_MIN_MINUTES, minutes));
  return { enabled, minutes, isDefault: !c };
}

/** 改全局默认。patch = { enabled?: boolean, minutes?: number } */
function writeChaseDefaults(patch) {
  const s = readSettingsJson();
  const cur = s.chase && typeof s.chase === "object" ? s.chase : {};
  s.chase = { enabled: cur.enabled !== false, minutes: cur.minutes ?? CHASE_FALLBACK_MINUTES, ...patch };
  mkdirSync(LOCAL_DIR, { recursive: true });
  writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2), "utf8");
  return chaseDefaults();
}

// 用 let：cmdPrefs 在同一个进程里改完设置要立刻换上新节点，不能还抱着旧的
let NEAR_NODES = resolveNearNodes();
const SNOOZE_MINUTES = Number(POLICY.snoozeMinutes || 15); // 延后一次滑多久
const LOCK_BEFORE_MINUTES = Number(POLICY.lockBeforeMinutes || 30); // 距截止这么近，延后直接关掉

/* ---------------- 环境变量 ---------------- */

function parseEnvFile(path) {
  const out = {};
  if (!path || !existsSync(path)) return out;
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("#")) continue;
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

const env = {
  ...parseEnvFile(join(WORKSPACE, "ddl-guard", ".env")),
  ...parseEnvFile(join(WORKSPACE, ".env")),
  ...process.env,
};

const SB_URL = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
// 兼容旧项目里的 SUPABASE_KEY 写法
const SB_KEY = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || "").trim();
const USE_SUPABASE = Boolean(SB_URL && SB_KEY) && !process.env.DDLG_OFFLINE;

/* ---------------- 时间工具 ----------------
 * bjParts / bjTime / bjHm / bjDow / fmtLocal / toIso / parseUserTime 都在 plan.mjs。
 */

/**
 * repeat 的取值（都是纯文本，不占新列）：
 *   daily     每天
 *   weekly    每 7 天（锚定建档那天的星期几，老数据用这个）
 *   weekly:3  每周三（1=周一 … 7=周日）
 */
/* parseRepeat / repeatText / periodKey / nextOccurrence / habitPlan 在 plan.mjs */

/* nextOccurrence / habitPlan / fmtLocal / toIso 都在 plan.mjs */

/* nextOccurrence / habitPlan 在 plan.mjs */

/* ---------------- 提醒计划 ---------------- */

/** 当前策略。每次现拼，所以用户在设置里改完立刻生效，不用重启 */
function planCtxNow() {
  const auto = readAutoSettings();
  return pure.planCtx({
    ...auto,
    nodes: REMIND_NODES,
    remindHour: REMIND_HOUR,
    remindMinute: REMIND_MINUTE,
    graceHours: GRACE_HOURS,
    graceDelayMs: GRACE_DELAY_MS,
    nearNodes: NEAR_NODES,
    lockBeforeMinutes: LOCK_BEFORE_MINUTES,
    maxPastHours: MAX_PAST_HOURS,
    snoozeMinutes: SNOOZE_MINUTES,
    maxSnooze: MAX_SNOOZE,
    finalBeforeMinutes: FINAL_BEFORE_MINUTES,
    finalRepeatMinutes: FINAL_REPEAT_MINUTES,
    dndPingMinutes: [40, 5],
  });
}

/** v2：温和节点 + 一个追杀节点。
 *  minutes 不传就按这条任务自己的设定（custom）或全局默认走；
 *  custom=true 表示这条单独设过，重排时不会被全局默认覆盖。
 */
const buildRemindPlan = (dueIso, nowMs = Date.now(), minutes, createdMs, custom) => {
  const def = chaseDefaults();
  const own = custom ? true : false;
  return pure.buildRemindPlanV2(dueIso, nowMs, {
    ...planCtxNow(),
    chaseMinutes: minutes === undefined || minutes === null ? def.minutes : minutes,
    // 全局关掉、这条又没单独设 → 不拦（生成一个 disabled 节点，界面上能看出「跟着全局关着」）
    chaseDisabled: !own && !def.enabled,
    chaseCustom: own,
    createdMs,
  });
};

/** 同一分钟内只留一条：完全重合时保留 custom（用户自己写的备注最具体），追杀节点永不被替换 */
function dedupePlan(list) {
  const seen = new Map();
  const out = [];
  for (const n of list) {
    const t = Date.parse(n && n.at);
    if (!Number.isFinite(t)) {
      out.push(n);
      continue;
    }
    const k = Math.round(t / 60e3);
    if (seen.has(k)) {
      const i = seen.get(k);
      const old = out[i];
      if (n.kind === "custom" && old.kind !== "custom" && old.kind !== CHASE_KIND) out[i] = n;
      continue;
    }
    seen.set(k, out.length);
    out.push(n);
  }
  return out;
}

/** v2 计划 + 原计划里那些「不属于自动档」的哨兵（静默、自建、监督、类型） */
function mergeV2(plan, dueIso, nowMs = Date.now(), minutes, createdMs) {
  const old = chaseNodeOf(plan);
  // 这条自己设过追杀时刻就沿用，没设过的一律跟着设置里的全局默认走
  const own = !!(old && old.custom && Number.isFinite(Number(old.minutes)));
  const mins = minutes ?? (own ? Number(old.minutes) : undefined);
  const base = buildRemindPlan(dueIso, nowMs, mins, createdMs, own);
  // 逐条关掉的档位在重排时保留（否则改个截止就全复活）
  const offKinds = new Set(
    (Array.isArray(plan) ? plan : []).filter((n) => n && n.disabled && n.kind !== CHASE_KIND).map((n) => n.kind)
  );
  if (offKinds.size) {
    for (const n of base) if (n && offKinds.has(n.kind)) n.disabled = true;
  }
  // 整条静音：重排后新生成的自动档也得继续静音
  const allMuted = (Array.isArray(plan) ? plan : []).some((n) => n && n.kind === MUTED_KIND && n.all);
  if (allMuted) {
    for (const n of base) {
      if (n && n.kind !== CHASE_KIND) {
        n.disabled = true;
        n.mutedAll = true;
      }
    }
  }
  // 这条被单独关掉过的，重排不许把它复活
  if (old && old.custom && old.disabled) {
    const i = base.findIndex((n) => n && n.kind === CHASE_KIND);
    if (i >= 0) base[i] = { ...base[i], disabled: true, label: "追杀时刻已关", at: null, sent: true };
  }
  const keep = new Set([MUTED_KIND, "custom", SUPERVISE_KIND]);
  const kept = (Array.isArray(plan) ? plan : []).filter((n) => n && keep.has(n.kind));
  const merged = dedupePlan([...base, ...kept].sort((a, b) => String(a.at).localeCompare(String(b.at))));
  return withShape(merged, shapeOf(plan));
}

const rebuildPlan = (row, nowMs) =>
  mergeV2(row.remind_plan, row.due_at, nowMs, undefined, row.created_at ? Date.parse(row.created_at) : undefined);
const withNextFinal = (p, nowMs) => pure.withNextFinal(p, nowMs, planCtxNow());
const tooOld = (dueIso, nowMs) => pure.tooOld(dueIso, nowMs, planCtxNow());

/** 勿扰兜底：算的部分在 plan.mjs（纯），写回 dnd.json 是副作用，留在这一层 */
function dndHits(rows, dnd, now, showing, dry) {
  const r = pure.dndHits(rows, dnd, now, showing, planCtxNow());
  if (r.changed && !dry) {
    try {
      writeDnd({ ...dnd, pings: r.pings });
    } catch {}
  }
  return r.hits;
}

/* ---------------- 状态哨兵 ----------------
 * muted / shape / supervise / promise / final 这些哨兵的 kind 常量都在 plan.mjs，
 * 「为什么用一个哨兵节点而不是加数据库列」的理由也写在那里。
 */
const FINAL_BEFORE_MINUTES = 60;
const FINAL_REPEAT_MINUTES = 10;

/* pickShape / shapeNode / shapeOf / withShape / planMeta / isReminder / isPromised /
 * superviseOf / rebuildPlan / silentPlan 都在 plan.mjs（纯计算，可单测） */

/* guessShape（含大/小任务那两条正则）/ parseUserTime 都在 plan.mjs */

async function savePlan(id, plan) {
  if (USE_SUPABASE) {
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ remind_plan: plan }),
    });
    return;
  }
  const rows = readLocal().map((r) => (r.id === id ? { ...r, remind_plan: plan } : r));
  writeLocal(rows);
}

/* tooOld 的包装见上面「提醒计划」那一段 */

/* ---------------- 清洗与去重 ---------------- */

function hashOf(sourceText, title) {
  const normalized = String(sourceText || "").replace(/\s+/g, "") + "|" + title.trim();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

// 来源字段在剪贴板队列里叫 src_app/src_window，在库里叫 source_app/source_window
function pickSrc(raw, kind) {
  const v =
    kind === "app"
      ? raw.source_app || raw.src_app || raw.sourceApp || raw.srcApp
      : raw.source_window || raw.src_window || raw.sourceWindow || raw.srcWindow;
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, kind === "app" ? 40 : 120) : null;
}

/** 加任务时 AI 从口语里读出的「提前 X 分钟」（可空） */
function clampChaseMinutes(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return undefined;
  return Math.min(CHASE_MAX_MINUTES, Math.max(CHASE_MIN_MINUTES, n));
}

function normalize(raw, idx, sharedSource) {
  if (!raw || typeof raw !== "object") throw new Error(`第 ${idx + 1} 条不是对象`);
  const title = String(raw.title ?? "").trim();
  if (!title) throw new Error(`第 ${idx + 1} 条缺少 title`);

  // 兼容新旧字段名：due_at / deadline，due_text / deadline_text
  const dueAt = toIso(raw.due_at ?? raw.deadline, "due_at", idx);
  const sourceText = String(raw.source_text ?? sharedSource ?? raw.raw_text ?? "").trim();

  // 类型：解析模型给了就用模型的，没给（手动加、老流程）就用规则兜一层，
  // 保证卡片一出现就有主按钮，不用等用户点一次才「猜到」。
  const action = raw.action ? String(raw.action).trim().slice(0, 200) : null;
  const shape = pickShape(raw.shape) || guessShape({ title, action, dueAt });

  return {
    id: raw.id || randomUUID(),
    title: title.slice(0, 60),
    action,
    due_text: raw.due_text ? String(raw.due_text).trim() : raw.deadline_text ? String(raw.deadline_text).trim() : null,
    due_at: dueAt,
    remind_plan: withShape(
      buildRemindPlan(dueAt, Date.now(), clampChaseMinutes(raw.chase_minutes), undefined, clampChaseMinutes(raw.chase_minutes) !== undefined),
      shape
    ),
    confidence: (() => {
      const c = Number(raw.confidence ?? 0.5);
      return Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0.5;
    })(),
    source_text: sourceText || null,
    source_hash: raw.source_hash ? String(raw.source_hash).trim().slice(0, 200) : hashOf(sourceText, title),
    // 剪贴板捕获器写的是 src_app/src_window，历史数据里也有 source_ 前缀，两种都认
    source_app: pickSrc(raw, "app"),
    source_window: pickSrc(raw, "window"),
    status: "pending",
    snooze_count: 0,
  };
}

/* ---------------- 本地存储 ---------------- */

function readLocal() {
  if (!existsSync(LOCAL_FILE)) return [];
  return readFileSync(LOCAL_FILE, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function writeLocal(rows) {
  mkdirSync(LOCAL_DIR, { recursive: true });
  writeFileSync(LOCAL_FILE, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}

function appendLocal(rows) {
  mkdirSync(LOCAL_DIR, { recursive: true });
  for (const r of rows) appendFileSync(LOCAL_FILE, JSON.stringify(r) + "\n", "utf8");
}

/* ---------------- Supabase ---------------- */

const sbHeaders = {
  apikey: SB_KEY,
  Authorization: `Bearer ${SB_KEY}`,
  "Content-Type": "application/json",
};

async function sb(path, init = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...sbHeaders, ...(init.headers || {}) },
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// 来源字段是后加的列。老库没有它时不能让「保存」整个失败，
// 所以第一次写库前探一下，探不到就自动降级（丢掉两个字段而已）。
//
// 每次进程启动都要探 3 次 = 3 个来回，面板一刷新就慢 1~2 秒。
// 探到「有」的结论写进本地缓存，跨进程复用；「没有」不缓存——
// 万一以后真加了列，不能被旧结论永久挡死。
const COLS_FILE = join(LOCAL_DIR, ".cols.json");
const _colCache = new Map();
let _colDisk = null;

function readColDisk() {
  if (_colDisk) return _colDisk;
  try {
    _colDisk = JSON.parse(readFileSync(COLS_FILE, "utf8")) || {};
  } catch {
    _colDisk = {};
  }
  return _colDisk;
}

async function hasColumn(name) {
  if (_colCache.has(name)) return _colCache.get(name);
  const disk = readColDisk();
  if (disk[name] === true) {
    _colCache.set(name, true);
    return true;
  }
  let ok = false;
  try {
    await sb("tasks?select=" + encodeURIComponent(name) + "&limit=1");
    ok = true;
  } catch {
    ok = false;
  }
  _colCache.set(name, ok);
  if (ok) {
    disk[name] = true;
    try {
      mkdirSync(LOCAL_DIR, { recursive: true });
      writeFileSync(COLS_FILE, JSON.stringify(disk, null, 2), "utf8");
    } catch {
      /* 缓存写不进去不影响功能 */
    }
  }
  return ok;
}
async function hasSourceCols() {
  return (await hasColumn("source_app")) && (await hasColumn("source_window"));
}

/* ---------------- 命令 ---------------- */

function argOf(name) {
  const i = process.argv.indexOf(name);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

function readInputJson() {
  // Windows 上 PowerShell 的 -Encoding UTF8 会写 BOM，JSON.parse 直接炸，先剥掉
  const clean = (t) => String(t).replace(/^\uFEFF/, "");
  const file = argOf("--file");
  if (file) return clean(readFileSync(file, "utf8"));
  const inline = argOf("--json");
  if (inline) return clean(inline);
  if (!process.stdin.isTTY) {
    const piped = clean(readFileSync(0, "utf8"));
    if (piped.trim()) return piped;
  }
  throw new Error("没有拿到任务 JSON：用 --file / --json，或从标准输入传入");
}

async function cmdSave() {
  const parsed = JSON.parse(readInputJson());
  const list = Array.isArray(parsed) ? parsed : parsed.tasks || [];
  const sharedSource = Array.isArray(parsed) ? null : parsed.source_text || null;
  if (!list.length) {
    console.log("没有任务需要保存（这段文本里没有要做的事）。");
    return;
  }

  const nowMs = Date.now();
  const saveAt = new Date(nowMs).toISOString();
  const rows = [];
  const dropped = [];
  list.forEach((raw, idx) => {
    const row = normalize(raw, idx, sharedSource);
    if (!row.created_at) row.created_at = saveAt;
    if (tooOld(row.due_at, nowMs)) {
      dropped.push({ ...row, reason: `截止时间早于 ${MAX_PAST_HOURS} 小时前，判定为历史通知` });
    } else {
      rows.push(row);
    }
  });

  const dry = process.argv.includes("--dry");
  if (dry) {
    console.log("(--dry 预览，不写库)");
    for (const r of rows) {
      const nodes = (r.remind_plan || []).filter(isReminder);
      console.log(
        `  ${r.title} | ${shapeOf(r.remind_plan) === "big" ? "大任务" : "小动作"} | 截止=${fmtLocal(r.due_at)} | 提醒节点 ${nodes.length} 个`
      );
      for (const n of nodes) console.log(`      · ${n.label}  ${fmtLocal(n.at)}`);
    }
    if (dropped.length) {
      console.log(`被护栏拦下 ${dropped.length} 条：`);
      for (const r of dropped) console.log(`  x ${r.title} —— ${r.reason}`);
    }
    return;
  }

  let saved = [];
  let skipped = [];

  if (USE_SUPABASE) {
    const canSrc = await hasSourceCols();
    const canParent = await hasColumn("parent_id");
    const payload = rows.map((r) => {
      const o = { ...r };
      if (!canSrc) {
        delete o.source_app;
        delete o.source_window;
      }
      if (!canParent) delete o.parent_id;
      return o;
    });
    const inserted = await sb("tasks?on_conflict=source_hash", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(payload),
    });
    saved = inserted || [];
    const savedHashes = new Set(saved.map((r) => r.source_hash));
    skipped = rows.filter((r) => !savedHashes.has(r.source_hash));
  } else {
    const existing = readLocal();
    const seen = new Set(existing.map((r) => r.source_hash));
    const fresh = [];
    for (const row of rows) {
      if (seen.has(row.source_hash)) skipped.push({ ...row, reason: "同一条消息里的同一个任务已经记过" });
      else {
        seen.add(row.source_hash);
        fresh.push(row);
      }
    }
    appendLocal(fresh);
    saved = fresh;
  }

  const where = USE_SUPABASE ? "Supabase / public.tasks" : `本地 ${LOCAL_FILE}`;
  console.log(`已保存 ${saved.length} 条到 ${where}`);
  for (const r of saved) {
    const next = (r.remind_plan || []).find(isReminder);
    const tag = shapeOf(r.remind_plan) === "big" ? "大任务" : "小动作";
    console.log(
      `  + ${r.title}  [${tag}]  截止=${fmtLocal(r.due_at)}  首次提醒=${next ? fmtLocal(next.at) : "无"}  id=${r.id}`
    );
  }
  if (skipped.length) {
    console.log(`跳过 ${skipped.length} 条重复：`);
    for (const r of skipped) console.log(`  = ${r.title}`);
  }
  if (dropped.length) {
    console.log(`护栏拦下 ${dropped.length} 条：`);
    for (const r of dropped) console.log(`  x ${r.title} —— ${r.reason}`);
  }
}

async function cmdList() {
  const limit = Number(argOf("--limit") || 20);
  const all = process.argv.includes("--all");
  const doneOnly = process.argv.includes("--done");
  let rows;
  if (USE_SUPABASE) {
    const q = new URLSearchParams();
    let cols = "id,title,action,due_at,due_text,remind_plan,status,confidence,snooze_count,source_text,created_at";
    if (await hasSourceCols()) cols += ",source_app,source_window";
    if (await hasColumn("steps")) cols += ",steps";
    if (await hasColumn("parent_id")) cols += ",parent_id";
    if (await hasColumn("repeat")) cols += ",repeat,streak,last_done_at";
    const hasDoneAt = await hasColumn("done_at");
    if (hasDoneAt) cols += ",done_at";
    q.set("select", cols);
    if (doneOnly) {
      // 已完成视图：最近做完的在前。老数据没有 done_at 就退到 created_at
      q.set("status", "eq.done");
      q.set("order", hasDoneAt ? "done_at.desc.nullslast" : "created_at.desc");
    } else {
      if (!all) q.set("status", "in.(pending,snoozed)");
      q.set("order", "due_at.asc.nullslast");
    }
    q.set("limit", String(limit));
    rows = await sb(`tasks?${q.toString()}`);
  } else {
    const pick = (r) =>
      doneOnly ? r.status === "done" : all || ["pending", "snoozed"].includes(r.status);
    rows = readLocal()
      .filter(pick)
      .sort((a, b) =>
        doneOnly
          ? String(b.done_at || b.created_at || "").localeCompare(String(a.done_at || a.created_at || ""))
          : String(a.due_at || "9999").localeCompare(String(b.due_at || "9999"))
      )
      .slice(0, limit);
  }

  // 旧计划/改截止后可能留下「未来节点 sent=true」的脏状态：显示和巡检前先修回来
  const fixNow = Date.now();
  rows = (rows || []).map((r) => {
    const rep = pure.repairFutureAuto(r.remind_plan, fixNow);
    return rep.changed ? { ...r, remind_plan: rep.plan } : r;
  });

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(rows || [], null, 2));
    return;
  }

  if (!rows?.length) {
    console.log("暂无未完成任务。");
    return;
  }
  for (const r of rows) {
    const next = (r.remind_plan || []).filter((n) => n.kind !== MUTED_KIND).find((n) => !n.sent && !n.disabled);
    console.log(
      `${r.title} | 截止 ${fmtLocal(r.due_at)} | 下次提醒 ${next ? fmtLocal(next.at) : "无"} | ${r.status}` +
        (all ? ` | id=${r.id}` : "")
    );
  }
}

/** --now "2026-11-07 17:00" 可以把时间钉住，用于演示和测试 */
function nowMs() {
  const i = process.argv.indexOf("--now");
  if (i !== -1 && process.argv[i + 1]) {
    const t = Date.parse(String(process.argv[i + 1]).replace(" ", "T") + "+08:00");
    if (!Number.isNaN(t)) return t;
  }
  return Date.now();
}

/**
 * 扫描：哪些提醒节点已经到点了。
 * 这是「防漏」的心脏 —— 定时任务每次跑一遍它，有输出就该打扰用户。
 *
 * 并发保护：两轮巡检撞在一起时，后来者直接退出，避免同一批节点被弹两遍。
 */
/* ---------------- 勿扰 ---------------- */
// 用户主动说「接下来几小时别烦我」。状态只落在本机 data/dnd.json，
// 不进库：它是当下一台机器的开关，不是任务数据。
// 规则：期间到点的普通提醒节点一律吞掉（标记已发，解禁时不补炸一屏），
// 只放行两道兜底——距截止 40 分钟、5 分钟各一次，每个任务各一行记录。
const DND_FILE = join(LOCAL_DIR, "dnd.json");
const DND_DEFAULT_MIN = 180;
const DND_MAX_MIN = 24 * 60;
// 勿扰放行的那两档（40 / 5 分钟）定义在 plan.mjs 的 ctx.dndPingMinutes

function readDnd() {
  try {
    const j = JSON.parse(readFileSync(DND_FILE, "utf8").replace(/^\uFEFF/, ""));
    return {
      until: Number(j.until) || 0,
      minutes: Number(j.minutes) || 0,
      setAt: Number(j.set_at) || 0,
      pings: j.pings && typeof j.pings === "object" ? j.pings : {},
    };
  } catch {
    return { until: 0, minutes: 0, setAt: 0, pings: {} };
  }
}

function writeDnd(j) {
  mkdirSync(LOCAL_DIR, { recursive: true });
  // 统一落成 snake_case，别让调用方传 setAt 就写成另一种键
  writeFileSync(
    DND_FILE,
    JSON.stringify(
      {
        until: Number(j.until) || 0,
        minutes: Number(j.minutes) || 0,
        set_at: Number(j.setAt ?? j.set_at) || 0,
        pings: j.pings && typeof j.pings === "object" ? j.pings : {},
      },
      null,
      2
    ),
    "utf8"
  );
}

/** 收掉过期状态：免得下一次勿扰沿用上一轮的「已提醒」记录 */
function currentDnd(now = Date.now()) {
  const d = readDnd();
  if (d.until && d.until <= now) {
    const empty = { until: 0, minutes: 0, set_at: now, pings: {} };
    try {
      writeDnd(empty);
    } catch {}
    return empty;
  }
  return d;
}

/* 勿扰兜底的计算在 plan.mjs（纯），写回 dnd.json 由上面的包装负责 */

async function cmdDnd() {
  const now = Date.now();
  const off = process.argv.includes("--off");
  const minutes = Number(argOf("--minutes") || 0);

  if (off) {
    writeDnd({ until: 0, minutes: 0, set_at: now, pings: {} });
    console.log(JSON.stringify({ ok: true, on: false }));
    return;
  }

  if (!minutes) {
    const d = currentDnd(now);
    if (d.until > now) {
      console.log(
        JSON.stringify({
          ok: true,
          on: true,
          until: new Date(d.until).toISOString(),
          untilText: fmtLocal(new Date(d.until).toISOString()),
          minutes: d.minutes,
          leftMs: d.until - now,
        })
      );
    } else {
      console.log(JSON.stringify({ ok: true, on: false }));
    }
    return;
  }

  const dur = Math.max(5, Math.min(DND_MAX_MIN, Math.round(minutes || DND_DEFAULT_MIN)));
  const until = now + dur * 60e3;
  writeDnd({ until, minutes: dur, set_at: now, pings: {} });
  console.log(
    JSON.stringify({
      ok: true,
      on: true,
      until: new Date(until).toISOString(),
      untilText: fmtLocal(new Date(until).toISOString()),
      minutes: dur,
      leftMs: dur * 60e3,
    })
  );
}

async function cmdDue() {
  const dry = process.argv.includes("--dry");

  if (dry) return runDue(); // 预览不写库，也不需要抢锁

  const ran = await withDueLock(runDue);
  if (!ran) {
    const outFile = argOf("--out");
    if (outFile) {
      try {
        writeFileSync(resolve(outFile), "[]", "utf8");
      } catch {}
    }
    console.log(process.argv.includes("--json") ? "[]" : "（上一轮巡检还没结束，本轮跳过）");
  }
}

/** 抢一把独占锁；抢不到返回 false。锁文件超过 3 分钟视为残骸，直接清掉。 */
async function withDueLock(fn) {
  mkdirSync(LOCAL_DIR, { recursive: true });
  const lock = join(LOCAL_DIR, "due.lock");
  const STALE_MS = 3 * 60e3;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lock, "wx");
      try {
        writeFileSync(fd, String(process.pid));
      } finally {
        closeSync(fd);
      }
      try {
        await fn();
        return true;
      } finally {
        try {
          unlinkSync(lock);
        } catch {}
      }
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let age = 0;
      try {
        age = Date.now() - statSync(lock).mtimeMs;
      } catch {
        continue;
      }
      if (age > STALE_MS) {
        try {
          unlinkSync(lock);
        } catch {}
        continue;
      }
      return false;
    }
  }
  return false;
}

/**
 * 「这只蟑螂已经贴在屏幕上了」——remind.mjs 启动时登记，关窗时注销。
 * due 看到登记过就跳过，哪怕库里节点还没标记（多轮巡检撞车、标记写回慢、
 * 或用户手动又跑了一次巡检）。这是「同一个任务一分钟弹一次」最后一道闸。
 * 进程被强杀来不及注销时，按 SHOWING_STALE_MS 自动过期，不会永久哑掉。
 */
const SHOWING_FILE = join(LOCAL_DIR, "showing.json");
const SHOWING_STALE_MS = 20 * 60e3;

function readShowing(nowMs = Date.now()) {
  /* 弹窗进程已经不在时，showing.json 就是上一轮留下的残影。
     认它会把对应任务静音 20 分钟 —— 用户看到的就是「提醒突然不弹了」。 */
  try {
    const lk = Number(readFileSync(join(LOCAL_DIR, "remind.lock"), "utf8").trim()) || 0;
    let live = false;
    if (lk > 0) {
      try {
        process.kill(lk, 0);
        live = true;
      } catch {}
    }
    if (!live) return new Set();
  } catch {
    return new Set();
  }
  try {
    const arr = JSON.parse(readFileSync(SHOWING_FILE, "utf8").replace(/^\uFEFF/, ""));
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr
        .filter((x) => x && x.id && nowMs - Number(x.at || 0) < SHOWING_STALE_MS)
        .map((x) => x.id)
    );
  } catch {
    return new Set();
  }
}

async function runDue() {
  const now = nowMs();
  const dry = process.argv.includes("--dry");

  // repeat（周期性任务）不是每套库都有；硬写进 select 会让整条命令 400，提醒直接哑掉
  let dueCols = "id,title,action,due_at,remind_plan,status";
  if (await hasColumn("repeat")) dueCols += ",repeat";
  const canParent = await hasColumn("parent_id");
  if (canParent) dueCols += ",parent_id";
  const rawRows = USE_SUPABASE
    ? await sb(`tasks?select=${dueCols}&status=in.(pending,snoozed)`)
    : readLocal().filter((r) => ["pending", "snoozed"].includes(r.status));
  const rows = (rawRows || []).map((r) => {
    const rep = pure.repairFutureAuto(r.remind_plan, now);
    return rep.changed ? { ...r, remind_plan: rep.plan } : r;
  });

  // 子任务弹窗要写「大任务·小任务」：先把父任务名查出来
  const parentIds = [...new Set((rows || []).map((r) => r.parent_id).filter(Boolean))];
  const parentTitles = new Map();
  for (const pid of parentIds) {
    if (USE_SUPABASE) {
      const p = await sb(`tasks?select=title&id=eq.${encodeURIComponent(pid)}`);
      if (p?.[0]?.title) parentTitles.set(pid, p[0].title);
    } else {
      const p = (rows || []).find((x) => x.id === pid) || readLocal().find((x) => x.id === pid);
      if (p?.title) parentTitles.set(pid, p.title);
    }
  }
  const titleOf = (r) => {
    const p = r.parent_id ? parentTitles.get(r.parent_id) : null;
    return p ? `${p}·${r.title}` : r.title;
  };

  // 温和 / 追杀分开收：追杀每条只弹一次；温和按「最早到点的那个节点」为锚点，
  // 把锚点后 10 分钟内的节点一起提前执行（规则：10 分钟内合并到最早那个时间点弹出）
  const MERGE_WINDOW_MS = 10 * 60e3;
  const chaseHits = [];
  const softCand = [];
  // 已经在屏幕上的不重复弹
  const showing = readShowing(now);
  const autoOn = readAutoSettings().autoRemind;
  for (const r of rows || []) {
    const plan = Array.isArray(r.remind_plan) ? r.remind_plan : [];

    // 追杀优先收集：温和卡片还挂在屏幕上时 showing 有它，但追杀到点不能被挡住，
    // 否则用户点完温和卡片之前，追杀能晚好几分钟（曾经 15:00 的追杀拖到 15:08）
    // 周期任务不弹追杀（强提醒已取消），历史遗留的 chase 节点也不认
    const chaseNode = r.repeat ? null : chaseHit(r, now);
    if (chaseNode) {
      chaseHits.push({ task: r, dueNodes: [chaseNode], chase: true });
      continue;
    }
    // 「关闭本条提醒」是任务级静音：自动和手动都不巡检；追杀时刻另有开关，不在这里静音
    if (pure.isTaskMuted(plan)) continue;
    if (showing.has(r.id)) continue;

    const remaining = plan.filter(
      (n) =>
        n &&
        isReminder(n) &&
        n.kind !== CHASE_KIND &&
        !n.sent &&
        // 全局自动提醒关掉后，旧计划里没来得及清掉的自动节点也不能再弹
        (autoOn || !/^(?:h\d+|d\d+|today|day0)$/.test(String(n.kind)))
    );
    if (!remaining.length) continue;
    const first = remaining
      .slice()
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];
    softCand.push({ task: r, first });
  }

  // 没有已到点的节点就一直等（不提前弹）；有，就以最早那个到点时刻为锚点，
  // 之后 10 分钟内的节点一起并进同一张面板，按截止时间从早到晚排。
  const softHits = [];
  const firedAt = softCand
    .filter((c) => Date.parse(c.first.at) <= now)
    .map((c) => Date.parse(c.first.at));
  if (firedAt.length) {
    const anchor = Math.min(...firedAt);
    for (const c of softCand) {
      if (Date.parse(c.first.at) <= anchor + MERGE_WINDOW_MS) {
        softHits.push({ task: c.task, dueNodes: [c.first], chase: false });
      }
    }
    softHits.sort(
      (a, b) => String(a.task.due_at || "").localeCompare(String(b.task.due_at || ""))
    );
  }

  // 追杀按 15 分钟窗口合并：最早那条为锚点，往后 15 分钟内的并成一组
  // （温和是 10 分钟；两者故意不同，免得提醒全挤在同一秒）
  const CHASE_MERGE_MS = 15 * 60e3;
  const sortedChase = chaseHits
    .slice()
    .sort((a, b) => Date.parse(a.dueNodes[0].at) - Date.parse(b.dueNodes[0].at));
  let anchorAt = 0;
  for (const h of sortedChase) {
    const at = Date.parse(h.dueNodes[0].at);
    if (!anchorAt || at - anchorAt > CHASE_MERGE_MS) anchorAt = at;
    h.group_id = new Date(anchorAt).toISOString();
    h.group_at = anchorAt;
  }

  // 勿扰：只压温和（标记已发，解禁不补炸），追杀照弹
  let dnd = readDnd();
  if (dnd.until && dnd.until <= now) {
    dnd = { until: 0, minutes: 0, setAt: 0, pings: {} };
    if (!dry) {
      try {
        writeDnd({ until: 0, minutes: 0, set_at: now, pings: {} });
      } catch {}
    }
  }
  // 同一追杀组只出一条 payload：组内所有任务的 id 一起带上，页面按 DDL 升序列
  const chaseLead = [];
  const seenGroup = new Set();
  for (const h of chaseHits) {
    if (seenGroup.has(h.group_id)) continue;
    seenGroup.add(h.group_id);
    h.group_items = chaseHits
      .filter((x) => x.group_id === h.group_id)
      .map((x) => ({ id: x.task.id, title: titleOf(x.task), due_at: x.task.due_at, action: x.task.action }))
      .sort((a, b) => String(a.due_at || "").localeCompare(String(b.due_at || "")));
    chaseLead.push(h);
  }

  // 先温和后追杀（规则⑥）：remind.mjs 看到 soft 开头，会把 tail 里的 chase 留到温和关闭后接力
  let hits = [...softHits, ...chaseLead];
  let dndFallback = [];
  if (dnd.until > now) {
    if (softHits.length && !dry) {
      try {
        await cmdDueMark(softHits, now);
      } catch {}
    }
    // 勿扰期间普通温和节点全部吞掉；只保留 40 / 5 分钟两档兜底。
    // 这两档是伪节点，不写回 remind_plan，只用于本轮开小窗。
    dndFallback = dndHits(rows || [], dnd, now, showing, dry);
    hits = [...chaseHits, ...dndFallback];
  }
  const allHits = [...chaseHits, ...softHits, ...dndFallback];

  const asJson = process.argv.includes("--json");
  const outFile = argOf("--out");

  if (!hits.length) {
    if (outFile) {
      try {
        writeFileSync(resolve(outFile), "[]", "utf8");
      } catch (e) {
        console.error(`写队列文件失败：${e.message}`);
      }
      console.log("现在没有需要提醒的任务。");
    } else {
      console.log(asJson ? "[]" : "现在没有需要提醒的任务。");
    }
    return;
  }

  if (asJson) {
    const payload = hits.map((h) => {
      const last = h.dueNodes[h.dueNodes.length - 1];
      // 「下一提醒节点」要跳过本次触发的节点，否则面板上会显示成「下一次 = 现在」
      const firedAts = new Set(h.dueNodes.map((n) => n.at));
      const restPlan = (h.task.remind_plan || []).filter((n) => !firedAts.has(n && n.at));
      return {
        id: h.task.id,
        title: titleOf(h.task),
        parent_title: h.task.parent_id ? parentTitles.get(h.task.parent_id) || null : null,
        action: h.task.action,
        due_at: h.task.due_at,
        label: last.label,
        // custom = 用户自己定的那条，弹窗要把他的备注原样摆出来
        label_kind: last.kind,
        // v2：soft = 温和卡片，chase = 追杀页
        mode: h.chase ? "chase" : "soft",
        dnd: !!h.dnd,
        chase_at: h.chase ? last.at : (chaseNodeOf(h.task.remind_plan) || {}).at || null,
        chase_text: chaseText(chaseMinutesOf(h.task.remind_plan)),
        next_at: h.chase ? null : (nextRemindNode(restPlan) || {}).at || null,
        // 追杀组：同组任务共用 group_id，组内任务清单给页面渲染
        group_id: h.chase ? h.group_id : null,
        group_at: h.chase ? h.group_at : null,
        group_items: h.chase ? h.group_items || [] : [],
        // 这条是「人不在的时候错过的」：命中节点已经过去 5 分钟以上
        missed: h.chase ? false : h.dueNodes.some((n) => now - Date.parse(n.at) > 5 * 60e3),
        // 兼容旧字段：final 现在等于 chase
        final: !!h.chase,
      };
    });
    const text = JSON.stringify(payload, null, 2);

    if (outFile) {
      try {
        writeFileSync(resolve(outFile), text, "utf8");
        console.log(`已写入 ${payload.length} 条待提醒 → ${outFile}`);
      } catch (e) {
        console.error(`写队列文件失败：${e.message}`);
        console.log(text);
      }
    } else {
      console.log(text);
    }

    if (!process.argv.includes("--dry")) await cmdDueMark(allHits, now);
    return;
  }

  // 迟到太久的，不逐条弹，合并成一条汇总（应用关了很久再打开的场景）
  // 阈值是策略，住在 reminder-nodes.json 的 bundleAfterHours
  const LATE_MS = POLICY.bundleAfterHours * 60 * 60 * 1000;
  const normal = [];
  const late = [];
  for (const hit of hits) {
    const lastNode = hit.dueNodes[hit.dueNodes.length - 1];
    if (now - Date.parse(lastNode.at) > LATE_MS) late.push(hit);
    else normal.push(hit);
  }

  for (const { task, dueNodes } of normal) {
    const overdue = task.due_at && Date.parse(task.due_at) < now;
    const label = overdue ? "已逾期" : dueNodes[dueNodes.length - 1].label;
    console.log(`[${label}] ${titleOf(task)}`);
    console.log(`    截止 ${fmtLocal(task.due_at)}${task.action ? " | " + task.action : ""}`);
  }

  if (late.length) {
    if (normal.length) console.log("");
    console.log(`【你不在的时候，错过了 ${late.length} 条提醒】`);
    for (const { task } of late) {
      const flag = task.due_at && Date.parse(task.due_at) < now ? "已逾期" : "即将到期";
      console.log(`  · ${titleOf(task)}  —  截止 ${fmtLocal(task.due_at)}（${flag}）`);
    }
    console.log("（已合并成这一条，不再逐条打扰）");
  }

  if (dry) {
    console.log("(--dry 预览，不标记已发送)");
    return;
  }

  await cmdDueMark(hits, now);
}

/* withNextFinal 的包装见上面「提醒计划」那一段 */

/** 标记这些节点已发送，避免下次重复弹 */
/** 截止时间已经过了（没有 due_at 的任务不算逾期）。
 *  注意要用调用方传进来的 now，跟 runDue 的时间基准保持一致，
 *  否则 `due --now <过去某刻>` 这种回放会算错。 */
function overdue(task, now = Date.now()) {
  const t = Date.parse((task && task.due_at) || "");
  return Number.isFinite(t) && t <= now;
}

async function cmdDueMark(hits, now = Date.now()) {
  if (USE_SUPABASE) {
    for (const { task, dueNodes, dnd } of hits) {
      if (dnd) continue; // 勿扰兜底提醒是伪节点，不动库里的提醒计划
      // 周期性任务：不标记已发，直接把这条节点滚到下一次
      if (task.repeat) {
        const hm = bjHm(Date.parse(dueNodes[dueNodes.length - 1].at));
        await sb("tasks?id=eq." + encodeURIComponent(task.id), {
          method: "PATCH",
          body: JSON.stringify({ remind_plan: pure.habitPlan(hm, task.repeat) }),
        });
        continue;
      }
      const sentAt = new Set(dueNodes.map((n) => n.at));
      let plan = (task.remind_plan || []).map((n) => (sentAt.has(n.at) ? { ...n, sent: true } : n));
      await sb(`tasks?id=eq.${task.id}`, { method: "PATCH", body: JSON.stringify({ remind_plan: plan }) });
    }
  } else {
    const all = readLocal();
    for (const { task, dueNodes, dnd } of hits) {
      if (dnd) continue; // 勿扰兜底提醒是伪节点，不动库里的提醒计划
      const idx0 = all.findIndex((r) => r.id === task.id);
      if (task.repeat) {
        if (idx0 === -1) continue;
        const hm = bjHm(Date.parse(dueNodes[dueNodes.length - 1].at));
        all[idx0].remind_plan = pure.habitPlan(hm, task.repeat);
        continue;
      }
      const sentAt = new Set(dueNodes.map((n) => n.at));
      const idx = all.findIndex((r) => r.id === task.id);
      if (idx === -1) continue;
      let plan = (all[idx].remind_plan || []).map((n) => (sentAt.has(n.at) ? { ...n, sent: true } : n));
      all[idx].remind_plan = plan;
    }
    writeLocal(all);
  }
}

/**
 * 给还没有提醒计划的任务补算一次。
 * 用途：旧数据迁移、或改了提醒规则后批量重算。
 */
async function cmdReplan() {
  if (!USE_SUPABASE) {
    const rows = readLocal();
    let n = 0;
    // 已拆解的大任务不该再排节点：它的提醒由子任务承担
    const parents = new Set(rows.filter((r) => r.parent_id).map((r) => r.parent_id));
    const next = rows.map((r) => {
      if (parents.has(r.id)) return { ...r, remind_plan: silentPlan(r.remind_plan) };
      if ((!r.remind_plan || !r.remind_plan.length) && r.due_at) {
        // 已经过期的不补排：buildRemindPlan 会给它造一个「now+1 分钟」的节点，
        // 重排一次就立刻弹一次，重排几次弹几次 —— 逾期任务让人自己处理，别再骚扰。
        if (Date.parse(r.due_at) < Date.now()) return r;
        n++;
        return { ...r, remind_plan: buildRemindPlan(r.due_at) };
      }
      return r;
    });
    writeLocal(next);
    console.log(`已为 ${n} 条任务生成提醒计划（本地）`);
    return;
  }

  const hasParent = await hasColumn("parent_id");
  const cols = "id,title,due_at,remind_plan" + (hasParent ? ",parent_id" : "");
  const rows = await sb(`tasks?select=${cols}&status=in.(pending,snoozed)`);

  // 被拆解的大任务：有子任务就闭嘴，提醒交给子任务
  let withKids = new Set();
  if (hasParent) {
    const kids = (await sb("tasks?select=parent_id&parent_id=not.is.null")) || [];
    withKids = new Set(kids.map((k) => k.parent_id).filter(Boolean));
  }

  let n = 0;
  for (const r of rows || []) {
    if (withKids.has(r.id)) {
      const want = silentPlan(r.remind_plan);
      if (JSON.stringify(r.remind_plan || []) !== JSON.stringify(want)) {
        await sb(`tasks?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify({ remind_plan: want }) });
      }
      continue;
    }
    if (!r.due_at) continue;
    if (Array.isArray(r.remind_plan) && r.remind_plan.length) continue;
    // 逾期的不补排（同上：会给它造「now+1 分钟」节点，重排一次弹一次）
    if (Date.parse(r.due_at) < Date.now()) continue;
    const plan = buildRemindPlan(r.due_at);
    await sb(`tasks?id=eq.${r.id}`, { method: "PATCH", body: JSON.stringify({ remind_plan: plan }) });
    n++;
    console.log(`  · ${r.title} -> ${plan.length} 个提醒节点`);
  }
  console.log(`已为 ${n} 条任务生成提醒计划`);
}

/** 只问一句「这条现在什么状态」：提醒窗口靠它判断要不要收工 */
async function cmdStatus() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs status <id>");
  const row = await getTaskRow(id);
  console.log(JSON.stringify({ status: row ? row.status : null }));
}

/** 一键清除：把「已完成」整批删掉（子任务本来就在同一张表里，一起走） */
async function cmdPurgeDone() {
  if (USE_SUPABASE) {
    // 先数一遍给用户一个交代，再删
    const rows = await sb("tasks?select=id&status=eq.done");
    const n = (rows || []).length;
    if (n) await sb("tasks?status=eq.done", { method: "DELETE", headers: { Prefer: "return=minimal" } });
    console.log(JSON.stringify({ ok: true, removed: n }));
    return;
  }
  const rows = readLocal();
  const keep = rows.filter((r) => r.status !== "done");
  const removed = rows.length - keep.length;
  writeLocal(keep);
  console.log(JSON.stringify({ ok: true, removed }));
}

/**
 * 一键清除回收站：永久删掉所有 status=dropped 的任务。
 * 备忘的回收站由面板本地 keep-trash.json 管，面板再补一刀。
 */
async function cmdPurgeTrash() {
  if (USE_SUPABASE) {
    const rows = await sb("tasks?select=id&status=eq.dropped");
    const n = (rows || []).length;
    if (n) await sb("tasks?status=eq.dropped", { method: "DELETE", headers: { Prefer: "return=minimal" } });
    console.log(JSON.stringify({ ok: true, removed: n }));
    return;
  }
  const rows = readLocal();
  const keep = rows.filter((r) => r.status !== "dropped");
  const removed = rows.length - keep.length;
  writeLocal(keep);
  console.log(JSON.stringify({ ok: true, removed }));
}

/**
 * 一键清除：把「已逾期」整批删掉。
 *
 * 判据必须和面板一致，不能简单写成 due_at < now —— 那样会把「一个大任务里
 * 只有某一段过期」的整棵树删掉，连还没到期的子任务一起。
 *
 *   叶子任务：自己过期
 *   有未完成子任务：父自己的截止过了，或者所有子任务都过了
 */
async function cmdPurgeOverdue() {
  const nowMs = Date.now();
  const rows = USE_SUPABASE
    ? (await sb("tasks?select=id,due_at,status,parent_id")) || []
    : readLocal();

  const byParent = new Map();
  for (const r of rows) {
    if (!r.parent_id) continue;
    if (!byParent.has(r.parent_id)) byParent.set(r.parent_id, []);
    byParent.get(r.parent_id).push(r);
  }

  const isOver = (r) => {
    const own = r.due_at ? Date.parse(r.due_at) : NaN;
    const ownLate = Number.isFinite(own) && own < nowMs;
    const kids = (byParent.get(r.id) || []).filter(
      (k) => k.status !== "done" && k.status !== "dropped"
    );
    if (!kids.length) return ownLate;
    if (ownLate) return true;
    const late = kids.filter((k) => k.due_at && Date.parse(k.due_at) < nowMs);
    return late.length === kids.length;
  };

  // 只在「顶层卡片」里挑：子任务在面板上是折叠在父卡里的，它自己永远不会
  // 单独出现在逾期栏。父卡没被判逾期时，它的子任务哪怕过期了也不该被清掉。
  const known = new Set(rows.map((r) => r.id));
  const isTop = (r) => !r.parent_id || !known.has(r.parent_id);

  const targets = rows.filter(
    (r) =>
      r.status !== "done" &&
      r.status !== "dropped" &&
      r.due_at &&
      isTop(r) &&
      isOver(r)
  );
  if (!targets.length) {
    console.log(JSON.stringify({ ok: true, removed: 0, withChildren: 0 }));
    return;
  }

  // 删父任务必须连子任务一起，否则它们会变成指向空 id 的孤儿，在面板上顶成顶层卡片
  const ids = new Set(targets.map((r) => r.id));
  for (const r of rows) if (r.parent_id && ids.has(r.parent_id)) ids.add(r.id);

  if (USE_SUPABASE) {
    await sb("tasks?id=in.(" + [...ids].map(encodeURIComponent).join(",") + ")", {
      method: "DELETE",
    });
  } else {
    const keep = readLocal().filter((r) => !ids.has(r.id));
    writeLocal(keep);
  }
  console.log(JSON.stringify({ ok: true, removed: targets.length, withChildren: ids.size }));
}

async function cmdDelete() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs delete <id>");
  if (USE_SUPABASE) {
    // 子任务不能留：父没了，它们就成了指向空 id 的孤儿，面板会把它们顶成顶层卡片
    let kids = [];
    if (await hasColumn("parent_id")) {
      kids = (await sb("tasks?select=id&parent_id=eq." + encodeURIComponent(id))) || [];
    }
    const ids = [id, ...kids.map((k) => k.id)];
    // 软删：只把状态标成 dropped，行还留着 —— 否则「回收站」无从谈起
    await sb("tasks?id=in.(" + ids.map(encodeURIComponent).join(",") + ")", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "dropped", updated_at: new Date().toISOString() }),
    });
    console.log(kids.length ? `已删除 ${id}（连同 ${kids.length} 个小任务）` : `已删除 ${id}`);
  } else {
    const rows = readLocal();
    const at = new Date().toISOString();
    let removed = 0;
    for (const r of rows) {
      if (r.id === id || r.parent_id === id) {
        r.status = "dropped";
        r.deleted_at = at;
        r.updated_at = at;
        removed++;
      }
    }
    writeLocal(rows);
    if (!removed) console.log("没找到这条 id");
    else if (removed > 1) console.log(`已删除 ${id}（连同 ${removed - 1} 个小任务）`);
    else console.log(`已删除 ${id}`);
  }
}

/** 这条任务下面还没做完的小任务 */
async function pendingChildren(id) {
  if (USE_SUPABASE) {
    if (!(await hasColumn("parent_id"))) return [];
    const rows = await sb(
      "tasks?select=id&parent_id=eq." + encodeURIComponent(id) + "&status=in.(pending,snoozed)"
    );
    return rows || [];
  }
  return readLocal().filter(
    (r) => r.parent_id === id && ["pending", "snoozed"].includes(r.status)
  );
}

/** 用户点了「我去做了」 */
/** 取一行任务的精简信息（周期性任务打卡要用到 repeat / remind_plan） */
async function getTaskRow(id) {
  if (USE_SUPABASE) {
    const hasRepeat = await hasColumn("repeat");
    const cols =
      "id,title,action,due_at,remind_plan,status,parent_id" + (hasRepeat ? ",repeat,streak,last_done_at" : "");
    const rows = await sb("tasks?select=" + cols + "&id=eq." + encodeURIComponent(id));
    return rows?.[0] || null;
  }
  return readLocal().find((r) => r.id === id) || null;
}

async function cmdDone() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs done <id>");

  // 周期性任务：点一下算「这一轮做了一次」，不结束任务，自己滚到下一轮
  const self = await getTaskRow(id);
  if (self && self.repeat) {
    const p = parseRepeat(self.repeat);
    const weekly = p.kind === "weekly";
    const times = weekly ? Math.min(7, Math.max(1, Number(p.times) || 1)) : 1;
    const unit = weekly ? "周" : "天";
    const nowMs = Date.now();
    const t0 = bjParts(nowMs);
    const t1 = self.last_done_at ? bjParts(Date.parse(self.last_done_at)) : null;
    const sameRound =
      self.last_done_at && periodKey(nowMs, p.kind) === periodKey(Date.parse(self.last_done_at), p.kind);
    const doneBefore = sameRound ? Number(self.streak) || 0 : 0;

    // 每天：同一轮连点两次不该算两次。
    // 每周 ×N：同一周可以点 N 次，点满之后才算重复。
    if (sameRound && (times <= 1 || doneBefore >= times)) {
      console.log(
        weekly
          ? `这周已经${times > 1 ? "做满 " + times + " 次" : "打过卡"}了：` + self.title
          : `这${unit}已经打过卡了：` + self.title + "（连续 " + doneBefore + " " + unit + "）"
      );
      return;
    }

    const gap = t1
      ? Math.round((Date.UTC(t0.y, t0.m, t0.d) - Date.UTC(t1.y, t1.m, t1.d)) / 86400e3)
      : null;
    const limit = weekly ? 8 : 1; // 每周留一天容错，别因为早一天晚一天就断掉
    // 每周要完成多次时，streak 记「这周已经做了几次」；其余情况仍记连续轮数
    const counting = weekly && times > 1;
    const streak = counting
      ? doneBefore + 1
      : gap === null || gap > limit
        ? 1
        : (Number(self.streak) || 0) + 1;
    const reached = counting ? streak >= times : true;

    const hm = Array.isArray(self.remind_plan) && self.remind_plan[0]
      ? bjHm(Date.parse(self.remind_plan[0].at))
      : null;
    // 已经打过卡的这一轮不再提醒：起点放到下一轮开始，否则「今天打过了，今晚还会响」。
    // 每周要完成多次、这次还没做满 → 明天同一时刻再提一次，别傻等到下周二。
    const nextFrom = Number(periodKey(nowMs, p.kind)) + (weekly ? 7 : 1) * 86400e3;
    const nextAt = counting && !reached ? pure.nextOccurrence(hm, "daily", nowMs) : null;
    // 周期任务不再有强提醒：顺手把历史遗留的 chase 节点清掉
    const patch = {
      streak,
      last_done_at: new Date().toISOString(),
      remind_plan: pure.habitPlan(hm, self.repeat, counting && !reached ? nowMs : nextFrom, {
        ...planCtxNow(),
        repeatChaseMinutes: 0,
        nextAt,
      }),
    };
    if (USE_SUPABASE) {
      await sb("tasks?id=eq." + encodeURIComponent(id), {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    } else {
      const rows = readLocal();
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("没找到 id：" + id);
      Object.assign(row, patch);
      writeLocal(rows);
    }
    const nextAt2 = patch.remind_plan[0].at;
    console.log(
      "打卡成功：" +
        self.title +
        (counting
          ? `（本周 ${streak}/${times}${reached ? "，达标" : ""}，下次 ` + fmtLocal(nextAt2) + "）"
          : `（连续 ${streak} ${unit}，下次 ` + fmtLocal(nextAt2) + "）")
    );
    return;
  }

  // 大任务是容器：下面的小任务没做完，就不许把大任务划掉
  const kids = await pendingChildren(id);
  if (kids.length) {
    throw new Error("还有 " + kids.length + " 个小任务没做完，先把它们点掉");
  }
  // 完成时刻给「已完成」视图排序用。表里还没 done_at 列时就不写，别让「完成」整个失败。
  const doneAt = new Date().toISOString();
  const canDoneAt = USE_SUPABASE ? await hasColumn("done_at") : true;

  // 「完成」就是结案：把还没弹的提醒节点全部标成已发。
  // 不清的话，这条任务只要被改回待办（或旧的巡检队列还在跑），一堆过期节点会当场炸开。
  let settled = null;
  if (USE_SUPABASE) {
    const got = await sb(`tasks?select=id,remind_plan&id=eq.${encodeURIComponent(id)}`);
    const cur = got?.[0]?.remind_plan;
    if (Array.isArray(cur)) settled = cur.map((n) => (n ? { ...n, sent: true } : n));
  } else {
    const cur = readLocal().find((r) => r.id === id);
    if (cur && Array.isArray(cur.remind_plan)) {
      settled = cur.remind_plan.map((n) => (n ? { ...n, sent: true } : n));
    }
  }

  if (USE_SUPABASE) {
    const patch = canDoneAt ? { status: "done", done_at: doneAt } : { status: "done" };
    if (settled) patch.remind_plan = settled;
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  } else {
    const rows = readLocal();
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`没找到 id：${id}`);
    row.status = "done";
    row.done_at = doneAt;
    if (settled) row.remind_plan = settled;
    writeLocal(rows);
  }
  console.log(`已完成：${id}`);
}

function readSettingsFile() {
  try {
    return JSON.parse(readFileSync(SETTINGS_PATH, "utf8").replace(/^\uFEFF/, "")) || {};
  } catch {
    return {};
  }
}

function writeSettingsFile(s) {
  try {
    writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2), "utf8");
  } catch {}
}

/**
 * 撤回完成：改回待办，并按当前时间重建计划。
 * 重建会把自动档的 sent 全部清掉（新对象），custom 也一并重置，
 * 所以下一次 due 巡检（60 秒内）会立刻按新规则判定要不要弹。
 */
async function cmdUndone() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs undone <id>");
  const row = await getTaskRow(id);
  if (!row) throw new Error("没找到 id：" + id);

  const nowMs = Date.now();
  const cleared = (Array.isArray(row.remind_plan) ? row.remind_plan : []).map((n) =>
    n ? { ...n, sent: false } : n
  );
  let plan;
  if (row.repeat) {
    const hm = cleared[0] ? bjHm(Date.parse(cleared[0].at)) : null;
    plan = pure.habitPlan(hm, row.repeat, nowMs, { ...planCtxNow(), repeatChaseMinutes: 0 });
  } else {
    plan = rebuildPlan({ ...row, remind_plan: cleared }, nowMs);
  }

  const patch = { status: "pending", remind_plan: plan, done_at: null };
  if (USE_SUPABASE) {
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
  } else {
    const rows = readLocal();
    const r = rows.find((x) => x.id === id);
    if (!r) throw new Error("没找到 id：" + id);
    Object.assign(r, patch);
    writeLocal(rows);
  }
  console.log(`已改回待办：${row.title || id}`);
}

/**
 * 每天 22:00 的「今日新增任务汇总」。
 * - 22:00 已过且今天还没弹过 → 生成一条 digest 队列项
 * - 今天 22:00 还没到 → 目标是昨天（昨天 22:00 没开机，今天开机补弹）
 * - 只补最近一天，更早的不补（避免开机被三天前的汇总糊脸）
 * - 目标日没有新增任务 → 不弹，也不记账（当天后来再新增还能补弹）
 */
async function cmdDigest() {
  const asJson = process.argv.includes("--json");
  const outFile = argOf("--out");
  const emit = (payload) => {
    const text = JSON.stringify(payload, null, 2);
    if (outFile) {
      try {
        writeFileSync(resolve(outFile), text, "utf8");
      } catch (e) {
        console.error(`写汇总文件失败：${e.message}`);
      }
    }
    if (asJson) console.log(text);
  };

  const nowMs = Date.now();
  const t = bjParts(nowMs);
  const key = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const todayKey = key(t.y, t.m, t.d);

  const settings = readSettingsFile();
  const pending = /^\d{4}-\d{2}-\d{2}$/.test(String(settings.pendingDigest || ""))
    ? String(settings.pendingDigest)
    : "";
  if (!pending && String(settings.lastDigest || "") === todayKey) return emit([]);

  const digestAt = /^\d{1,2}:\d{2}$/.test(String(settings.digestAt || "")) ? String(settings.digestAt) : "22:00";
  const [digestHour, digestMinute] = digestAt.split(":").map(Number);
  let dayKey;
  let dayStart;
  let dayEnd;
  if (pending) {
    const [py, pm, pd] = pending.split("-").map(Number);
    dayKey = pending;
    dayStart = bjTime(py, pm - 1, pd, 0, 0);
    dayEnd = dayStart + 86400e3;
    if (nowMs - dayEnd > 36 * 3600e3 || String(settings.lastDigest || "") === dayKey) {
      writeSettingsFile({ ...settings, pendingDigest: "" });
      return emit([]);
    }
  } else {
    const todayDigest = bjTime(t.y, t.m, t.d, digestHour, digestMinute);
    let ty = t.y;
    let tm = t.m;
    let td = t.d;
    if (nowMs < todayDigest) {
      const y = bjParts(nowMs - 86400e3);
      ty = y.y;
      tm = y.m;
      td = y.d;
    }
    // 再往前就不补了
    if (nowMs - bjTime(ty, tm, td, digestHour, digestMinute) > 36 * 3600e3) return emit([]);
    dayKey = key(ty, tm, td);
    if (String(settings.lastDigest || "") === dayKey) return emit([]);
    dayStart = bjTime(ty, tm, td, 0, 0);
    dayEnd = dayStart + 86400e3;
  }

  const canCreated = USE_SUPABASE ? await hasColumn("created_at") : true;
  if (!canCreated) return emit([]);
  const cols = "id,title,status,due_at,remind_plan,action,created_at";
  const rows = USE_SUPABASE
    ? await sb(`tasks?select=${cols}&status=in.(pending,snoozed,done)`)
    : readLocal().filter((r) => ["pending", "snoozed", "done"].includes(r.status));

  const fresh = (rows || []).filter((r) => {
    const at = Date.parse(r.created_at || "");
    return Number.isFinite(at) && at >= dayStart && at < dayEnd;
  });
  if (!fresh.length) {
    if (pending) writeSettingsFile({ ...settings, pendingDigest: "" });
    return emit([]);
  }

  // 勿扰：22:00 的汇总不弹，也不记 lastDigest；先记下待发日期，等勿扰结束再补。
  const dnd = currentDnd(nowMs);
  if (dnd.until > nowMs) {
    if (String(settings.pendingDigest || "") !== dayKey) {
      writeSettingsFile({ ...settings, pendingDigest: dayKey });
    }
    return emit([]);
  }

  const items = fresh
    .map((r) => ({
      id: r.id,
      title: r.title,
      done: r.status === "done",
      // 汇总页给「大任务」挂红色标签：形状在建任务时就判好存进 remind_plan，
      // 老数据没判过就按同一套规则兜底猜一次
      complex:
        (shapeOf(r.remind_plan) ||
          guessShape({ title: r.title, action: r.action, dueAt: r.due_at })) === "big",
      due_at: r.due_at || null,
      chase_text: r.due_at ? chaseText(chaseMinutesOf(r.remind_plan)) : null,
      nodes: (Array.isArray(r.remind_plan) ? r.remind_plan : [])
        .filter((n) => n && isReminder(n) && n.kind !== CHASE_KIND && n.kind !== CHASE_KIND)
        .map((n) => ({ label: n.label, at: n.at }))
        .sort((a, b) => String(a.at).localeCompare(String(b.at))),
    }))
    .sort((a, b) => String(a.due_at || "9999").localeCompare(String(b.due_at || "9999")));

  writeSettingsFile({ ...settings, lastDigest: dayKey, pendingDigest: "" });
  emit([{ type: "digest", date: dayKey, items }]);
  if (!asJson && !outFile) console.log(`今日新增 ${items.length} 条`);
}

/** 用户点了「延后 N 分钟」：补一个新节点，状态转 snoozed */
/* snoozeTarget 在 plan.mjs（纯计算：给 row + 分钟数，算出新的时间点） */

/** 这个任务是不是已经被拆成小任务了（还有没做完的小任务） */
async function hasOpenKids(id) {
  if (!USE_SUPABASE) {
    return readLocal().some((k) => k.parent_id === id && k.status !== "done" && k.status !== "dropped");
  }
  if (!(await hasColumn("parent_id"))) return false;
  const kids = await sb(`tasks?select=id,status&parent_id=eq.${encodeURIComponent(id)}`);
  return (kids || []).some((k) => k.status !== "done" && k.status !== "dropped");
}

/** 用户指定了一个新的提醒时刻：抑制窗口内的旧节点作废，再插一条新的（v2） */
function scheduleManual(row, atMs, mode) {
  const plan = Array.isArray(row.remind_plan) ? row.remind_plan : [];
  const chase = chaseDeadlineMs(row);
  if (Number.isFinite(chase) && atMs >= chase) {
    throw new Error("提醒时间要早于追杀时刻。");
  }
  if (atMs <= Date.now() + 60e3) {
    throw new Error("提醒时间至少要在 1 分钟之后。");
  }
  return withManualNode(suppressPlan(plan, atMs, mode), atMs);
}

async function cmdSnooze() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs snooze <id> [--minutes 15] [--at 时间] [--mode manual|preset]");
  const minutes = Number(argOf("--minutes") || SNOOZE_MINUTES);
  const atRaw = argOf("--at");
  const nowMs = Date.now();
  const atMs = atRaw ? Date.parse(atRaw) : nowMs + minutes * 60e3;
  const mode = argOf("--mode") || (atRaw ? "manual" : "preset");
  const shown = new Date(atMs).toISOString();

  // 已经被拆解的大任务：提醒都归小任务，别在父任务上再动手
  if (await hasOpenKids(id)) {
    throw new Error("这个大任务已经拆成小任务了，去处理小任务。");
  }

  if (USE_SUPABASE) {
    const rows = await sb(`tasks?select=id,due_at,remind_plan&id=eq.${encodeURIComponent(id)}`);
    const row = rows?.[0];
    if (!row) throw new Error(`没找到 id：${id}`);
    const plan = scheduleManual(row, atMs, mode);
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "snoozed", remind_plan: plan }),
    });
    console.log(`已设置提醒：${shown}`);
    return;
  }

  const rows = readLocal();
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error(`没找到 id：${id}`);
  row.status = "snoozed";
  row.remind_plan = scheduleManual(row, atMs, mode);
  writeLocal(rows);
  console.log(`已设置提醒：${shown}`);
}

/**
 * 追杀页上答对了题：把这条的追杀节点标成已发（v2）。
 * 它不再代表「静默期」，只是「这一次追杀处理过了」。改 DDL 时 rearmChase 会重新武装。
 */
async function cmdPromise() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs promise <id>");

  if (await hasOpenKids(id)) {
    throw new Error("这个大任务已经拆成小任务了，去处理小任务。");
  }

  const mark = (row) => {
    if (!row) throw new Error(`没找到 id：${id}`);
    if (row.status === "done" || row.status === "dropped") throw new Error("这条已经处理完了。");
    return (Array.isArray(row.remind_plan) ? row.remind_plan : []).map((n) =>
      n && n.kind === CHASE_KIND ? { ...n, sent: true } : n
    );
  };

  if (USE_SUPABASE) {
    const rows = await sb(`tasks?select=id,due_at,remind_plan,status&id=eq.${encodeURIComponent(id)}`);
    const plan = mark((rows || [])[0]);
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ remind_plan: plan }),
    });
    console.log(JSON.stringify({ ok: true, chaseDone: true }));
    return;
  }

  const rows = readLocal();
  const row = rows.find((r) => r.id === id);
  row.remind_plan = mark(row);
  writeLocal(rows);
  console.log(JSON.stringify({ ok: true, chaseDone: true }));
}

/**
 * 新建一件周期性任务（每天 / 每周固定时间提醒，做完打卡，不消失）。
 *
 *   tasks.mjs habit --json '{"title":"背单词","time":"21:30","repeat":"daily"}'
 *   tasks.mjs habit --json '{"title":"交实验报告","time":"17:00","repeat":"weekly:3"}'
 */
async function cmdHabit() {
  const raw = JSON.parse(readInputJson());
  const title = String(raw.title ?? "").trim();
  if (!title) throw new Error("周期性任务要有名字");
  if (USE_SUPABASE && !(await hasColumn("repeat"))) {
    throw new Error("tasks 表还没有 repeat 列，先把列加上");
  }

  // 只认这几种：daily / weekly / weekly:1~7 / weekly:2x3（每周二起、这周做 3 次）
  const p = parseRepeat(raw.repeat);
  const times = p.kind === "weekly" ? Math.min(7, Math.max(1, Number(raw.times || p.times) || 1)) : 1;
  const repeat =
    p.kind === "weekly"
      ? "weekly" + (p.dow ? ":" + p.dow : "") + (times > 1 ? "x" + times : "")
      : "daily";
  const hm = /^\d{1,2}:\d{2}$/.test(String(raw.time || "")) ? String(raw.time) : null;
  const row = {
    id: randomUUID(),
    title: title.slice(0, 40),
    action: raw.action ? String(raw.action).trim().slice(0, 200) : null,
    due_text: repeatText(repeat),
    due_at: null,
    remind_plan: pure.habitPlan(hm, repeat),
    confidence: 1,
    source_text: null,
    // 同标题 + 同频次 + 同时间只留一件：手抖点两次不该出现两条「背单词」
    source_hash: hashOf("habit:" + title + ":" + repeat + ":" + (hm || ""), title),
    source_app: null,
    source_window: null,
    status: "pending",
    snooze_count: 0,
    repeat,
    streak: 0,
    last_done_at: null,
  };

  if (USE_SUPABASE) {
    const canParent = await hasColumn("parent_id");
    const payload = { ...row };
    if (!canParent) delete payload.parent_id;
    const added = await sb("tasks?on_conflict=source_hash", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify([payload]),
    });
    if (Array.isArray(added) && added.length === 0) {
      console.log(
        "已经有一件一样的了：" + row.title + "（" + repeatText(repeat) + (hm ? " " + hm : "") + "）"
      );
      return;
    }
  } else {
    const dup = readLocal().find(
      (r) => r.repeat && r.title === row.title && r.repeat === row.repeat
    );
    if (dup) {
      console.log("已经有一件一样的了：" + row.title + "（" + repeatText(repeat) + "）");
      return;
    }
    appendLocal([row]);
  }

  console.log(
    "已加周期性任务：" + row.title + "（" + repeatText(repeat) +
      (hm ? " " + hm : "") + "，下次 " + fmtLocal(row.remind_plan[0].at) + "）"
  );
}

/**
 * 倒排工期：把一个「大任务」拆成几个真的子任务（各自独立入库、各有截止与提醒）。
 *
 *   tasks.mjs subtasks --parent <id> --file <json> [--force]
 *
 * 子任务和普通任务在同一张表，靠 parent_id 认亲 —— 所以「防漏」那套
 * （巡检、蟑螂、完成/延后/删除）一行都不用改，子任务天然就会各自弹。
 */
async function cmdSubtasks() {
  const parentId = argOf("--parent");
  const force = process.argv.includes("--force");
  if (!parentId) throw new Error("用法：tasks.mjs subtasks --parent <id> --file <json>");

  const raw = JSON.parse(readInputJson());
  const list = (Array.isArray(raw) ? raw : raw.subtasks || []).filter(
    (x) => x && String(x.title || "").trim()
  );
  if (!list.length) throw new Error("没有可用的子任务");

  if (USE_SUPABASE && !(await hasColumn("parent_id"))) {
    throw new Error("tasks 表还没有 parent_id 列，先把列加上再拆");
  }

  // 父任务：继承来源、置信度、原文（子任务不重复存原文，靠 parent_id 追）
  let parent;
  let existingKids = [];
  if (USE_SUPABASE) {
    const rows = await sb(
      "tasks?select=id,title,action,due_at,due_text,source_text,source_hash,confidence,source_app,source_window,parent_id,status,remind_plan&id=eq." +
        encodeURIComponent(parentId)
    );
    parent = rows?.[0];
    if (!parent) throw new Error("找不到父任务：" + parentId);
    if (await hasColumn("parent_id")) {
      existingKids =
        (await sb(
          "tasks?select=id,status&parent_id=eq." + encodeURIComponent(parentId)
        )) || [];
    }
  } else {
    const rows = readLocal();
    parent = rows.find((r) => r.id === parentId);
    if (!parent) throw new Error("找不到父任务：" + parentId);
    existingKids = rows.filter((r) => r.parent_id === parentId);
  }

  const alive = existingKids.filter((k) => k.status !== "done");
  if (alive.length && !force) {
    throw new Error("已经拆过了（" + alive.length + " 个没做完）。要重排请带 --force");
  }
  if (alive.length && force && USE_SUPABASE) {
    // 重排：只清掉没做完的，做完的留着（那是真实的工作量）
    const ids = alive.map((k) => k.id);
    await sb("tasks?id=in.(" + ids.map(encodeURIComponent).join(",") + ")", {
      method: "DELETE",
    });
  } else if (alive.length && force) {
    const keep = new Set(alive.map((k) => k.id));
    writeLocal(readLocal().filter((r) => !keep.has(r.id)));
  }

  const parentDueMs = parent.due_at ? Date.parse(parent.due_at) : null;
  const nowMs = Date.now();
  const rows = [];
  const seen = new Set();

  list.slice(0, 6).forEach((s, i) => {
    const row = normalize(
      {
        title: s.title,
        action: s.action,
        due_text: s.due_text,
        due_at: s.due_at,
        confidence: parent.confidence ?? 0.8,
      },
      i,
      parent.source_text || ""
    );

    // 时间兜底：模型没给 / 给到父截止之后，就用父截止
    let dueMs = row.due_at ? Date.parse(row.due_at) : NaN;
    if (!Number.isFinite(dueMs) || dueMs > (parentDueMs ?? Infinity)) dueMs = parentDueMs;
    // 模型经常把「08:00」写成今天的 ISO：父截止在明天时，这个 08:00 应该是明天。
    // 如果算出来已经过去、而父截止还没到，就往后顺延整天，直到落在 now 之后且早于父截止。
    if (
      Number.isFinite(dueMs) &&
      dueMs < nowMs + 5 * 60e3 &&
      Number.isFinite(parentDueMs) &&
      parentDueMs > nowMs + 5 * 60e3
    ) {
      let cand = dueMs;
      for (let k = 0; k < 8; k++) {
        cand += 86400e3;
        if (cand >= nowMs + 5 * 60e3) break;
      }
      if (cand < parentDueMs) dueMs = cand;
    }
    if (Number.isFinite(dueMs) && dueMs < nowMs + 5 * 60e3) dueMs = nowMs + 30 * 60e3;
    row.due_at = Number.isFinite(dueMs) ? new Date(dueMs).toISOString() : null;
    row.remind_plan = buildRemindPlan(row.due_at, nowMs);

    row.parent_id = parent.id;
    row.source_text = parent.source_text || null;
    row.source_app = parent.source_app || null;
    row.source_window = parent.source_window || null;
    row.source_hash = hashOf(String(parent.source_hash || parent.id) + "|sub" + i, row.title);

    if (seen.has(row.source_hash)) return;
    seen.add(row.source_hash);
    rows.push(row);
  });

  if (!rows.length) throw new Error("子任务都重复了，没有新增");

  let saved = rows;
  if (USE_SUPABASE) {
    const canParent = await hasColumn("parent_id");
    const canSrc = await hasSourceCols();
    const payload = rows.map((r) => {
      const o = { ...r };
      if (!canParent) delete o.parent_id;
      if (!canSrc) {
        delete o.source_app;
        delete o.source_window;
      }
      return o;
    });
    const inserted = await sb("tasks?on_conflict=source_hash", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(payload),
    });
    saved = inserted || [];
  } else {
    appendLocal(rows);
  }

  // 拆完之后，大任务自己就不再单独弹了：提醒权交给子任务（时间也由子任务各自的 DDL 决定）。
  // 但用户亲手加的提醒（kind=custom）要留着；再打一个「自动已关」哨兵，
  // 免得下次 replan 又把自动档加回来。
  if (saved.length) {
    const nextPlan = [
      ...planMeta(parent.remind_plan).custom,
      { kind: MUTED_KIND, at: MUTED_AT, label: "自动提醒已关闭", sent: true },
    ].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
    if (USE_SUPABASE) {
      await sb(`tasks?id=eq.${encodeURIComponent(parent.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ remind_plan: nextPlan }),
      });
    } else {
      const all = readLocal();
      const p = all.find((r) => r.id === parent.id);
      if (p) {
        p.remind_plan = nextPlan;
        writeLocal(all);
      }
    }
  }

  console.log("已从「" + parent.title + "」拆出 " + saved.length + " 个小任务" + (force ? "（重排）" : ""));
  console.log("  （大任务本身已停止单独提醒，之后由这些小任务按各自的截止时间提醒，标题显示为「" + parent.title + "·小任务」）");
  for (const r of saved) {
    const next = (r.remind_plan || [])[0];
    console.log("  - " + r.title + "  截止=" + fmtLocal(r.due_at) + "  首次提醒=" + (next ? fmtLocal(next.at) : "无") + "  id=" + r.id);
  }
}

/** 面板「AI 帮我开个头」的结果落地：存进任务自己的 steps 列，换台电脑也还在 */
async function cmdSteps() {
  const id = process.argv[3];
  const file = argOf("--file");
  if (!id) throw new Error("用法：tasks.mjs steps <id> --file <json>");
  let steps = [];
  if (file) {
    const j = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    steps = (Array.isArray(j) ? j : j.steps || [])
      .map((x) => String(typeof x === "string" ? x : x.text || "").trim())
      .filter(Boolean)
      .slice(0, 4);
  }
  if (!steps.length) throw new Error("没有可存的步骤");

  if (USE_SUPABASE) {
    if (!(await hasColumn("steps"))) throw new Error("tasks 表还没有 steps 列");
    await sb("tasks?id=eq." + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ steps }),
    });
  } else {
    const rows = readLocal();
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error("没找到 id：" + id);
    row.steps = steps;
    writeLocal(rows);
  }
  console.log("已保存 " + steps.length + " 个步骤：" + id);
}

/**
 * 读一条任务的最小状态：弹窗启动时靠它判断「延后」还剩几次额度。
 *   tasks.mjs meta <id>
 */
async function cmdMeta() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs meta <id>");
  if (USE_SUPABASE) {
    const canParent = await hasColumn("parent_id");
    const cols = "id,title,status,snooze_count,due_at" + (canParent ? ",parent_id" : "");
    const rows = await sb(`tasks?select=${cols}&id=eq.${encodeURIComponent(id)}`);
    const row = rows?.[0];
    if (!row) throw new Error(`没找到 id：${id}`);
    // 子任务要知道自己属于哪个大任务：弹窗标题得写成「大任务·小任务」
    let parent_title = null;
    if (row.parent_id) {
      const p = await sb(`tasks?select=title&id=eq.${encodeURIComponent(row.parent_id)}`);
      parent_title = p?.[0]?.title || null;
    }
    console.log(JSON.stringify({ ...row, parent_title }));
    return;
  }
  const all = readLocal();
  const row = all.find((r) => r.id === id);
  if (!row) throw new Error(`没找到 id：${id}`);
  const parent = row.parent_id ? all.find((r) => r.id === row.parent_id) : null;
  console.log(JSON.stringify({
    id: row.id,
    title: row.title,
    status: row.status,
    snooze_count: row.snooze_count || 0,
    due_at: row.due_at,
    parent_id: row.parent_id || null,
    parent_title: parent?.title || null,
  }));
}

/**
 * 提醒时间的「自行设置」入口（面板用，人也能直接敲）：
 *   tasks.mjs remind <id>                                   看当前计划
 *   tasks.mjs remind <id> --add "2026-11-18T21:00" --label "交前再看一眼"
 *   tasks.mjs remind <id> --del "2026-11-18T21:00"          删掉某条自定义提醒
 *   tasks.mjs remind <id> --auto off|on                      关掉/恢复自动倒排提醒
 *   tasks.mjs remind <id> --reset                            一键回到默认自动提醒
 */
/**
 * 任务类型：读 / 写
 *   node tasks.mjs shape <id>                     # 只读，顺便给出规则判定结果
 *   node tasks.mjs shape <id> --value big|small   # 手改
 *   node tasks.mjs shape <id> --file <json>       # {"shape":"big"}，面板 AI 判定后写回
 */
async function cmdShape() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs shape <id> [--value big|small] [--file json]");
  const row = USE_SUPABASE
    ? (await sb("tasks?select=id,title,action,due_at,remind_plan&id=eq." + encodeURIComponent(id)))?.[0]
    : readLocal().find((r) => r.id === id);
  if (!row) throw new Error(`没找到 id：${id}`);

  const cur = shapeOf(row.remind_plan);
  let want = pickShape(argOf("--value"));
  const file = argOf("--file");
  if (file) {
    const j = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    want = pickShape(Array.isArray(j) ? null : j.shape) || want;
  }

  if (!want) {
    const guess = guessShape({ title: row.title, action: row.action, dueAt: row.due_at });
    console.log(JSON.stringify({ id, title: row.title, shape: cur, guess }, null, 2));
    return;
  }

  await savePlan(id, withShape(row.remind_plan, want));
  console.log(`已标记：${row.title} → ${want === "big" ? "大任务（主按钮给排工期）" : "小动作（主按钮给开个头）"}`);
}

async function cmdRemind() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs remind <id> [--add 时间] [--del 时间] [--auto on|off] [--reset]");
  // 不用 getTaskRow：它会先去探 repeat / parent_id 列存不存在，
  // 面板每点一次都要多花两次 HTTP（而且面板等不起）。这里只取需要的四列。
  const row = USE_SUPABASE
    ? (await sb("tasks?select=id,title,due_at,remind_plan,status&id=eq." + encodeURIComponent(id)))?.[0]
    : readLocal().find((r) => r.id === id);
  if (!row) throw new Error(`没找到 id：${id}`);

  let plan = Array.isArray(row.remind_plan) ? row.remind_plan.map((n) => ({ ...n })) : [];
  let changed = false;
  const now = Date.now();

  const addRaw = argOf("--add");
  const addAt = argOf("--at");
  if (addRaw || addAt) {
    // 一句话（周五晚上七点半 / 提前两小时）或前端算好的 ISO，都走 when.mjs 同一份解析
    const w = addAt
      ? parseWhen(addAt, { mode: "remind" })
      : parseWhen(addRaw, { mode: "remind", anchorMs: Date.parse(row.due_at || "") });
    if (!w.ok) {
      throw new Error((w.message || "没听懂这个时间") + "：" + (addAt || addRaw) + " · " + (w.help || WHEN_HELP_REMIND));
    }
    if (w.past) throw new Error("这个时间已经过去了：" + w.text + " · 说个晚一点的");
    const at = w.at;
    if (Date.parse(at) <= now + 30e3) throw new Error("提醒时间得晚于现在");
    if (plan.some((n) => n.kind === "custom" && Math.abs(Date.parse(n.at) - Date.parse(at)) <= 60e3)) {
      throw new Error("这个时间附近已经有提醒了");
    }
    const label = (argOf("--label") || "").trim().slice(0, 40) || (w.kind === "off" ? w.phrase : "") || "我设的提醒";
    plan.push({ kind: "custom", at, label, sent: false });
    changed = true;
  }

  const delRaw = argOf("--del");
  const delAt = argOf("--at-del");
  if (delRaw || delAt) {
    const w = delAt ? parseWhen(delAt) : parseWhen(delRaw, { mode: "remind", anchorMs: Date.parse(row.due_at || "") });
    if (!w.ok) throw new Error("看不懂要删的提醒时间：" + (delAt || delRaw));
    const ms = w.ms;
    const before = plan.length;
    // 人说的「两小时后」和落库时刻差几秒，删的时候给 1 分钟容差
    plan = plan.filter((n) => !(n.kind === "custom" && Math.abs(Date.parse(n.at) - ms) <= 60e3));
    if (plan.length === before) throw new Error("没找到这条自定义提醒");
    changed = true;
  }

  const autoRaw = argOf("--auto");
  if (autoRaw !== null) {
    const on = !/^(off|0|false|no)$/i.test(String(autoRaw));
    if (on) {
      plan = plan.filter((n) => n.kind !== MUTED_KIND);
      // 恢复自动时保留已经响过的档（sent=true），只补缺失的那些，免得一开就重弹
      const have = new Set(plan.filter((n) => n.kind !== "custom").map((n) => n.kind));
      for (const n of buildRemindPlan(row.due_at)) if (!have.has(n.kind)) plan.push(n);
      // 旧计划里未来节点却标了已响：重新打开自动提醒时一并修掉
      plan = pure.repairFutureAuto(plan, now).plan;
    } else {
      // 关自动提醒只清自动档，任务类型哨兵得跟着走，不然卡片按钮会退回猜的
      plan = withShape(plan.filter((n) => n.kind === "custom"), shapeOf(plan));
      plan.push({ kind: MUTED_KIND, at: MUTED_AT, label: "自动提醒已关闭", sent: true });
    }
    changed = true;
  }

  // 逐条关闭/打开某一档自动提醒：节点留在计划里，只打 disabled 标记
  const nodeOff = argOf("--node-off");
  const nodeOn = argOf("--node-on");
  if (nodeOff || nodeOn) {
    const kind = String(nodeOff || nodeOn || "").trim();
    const n = plan.find((x) => x && x.kind === kind);
    if (!n) throw new Error(`没找到这一档：${kind}`);
    if (nodeOff) n.disabled = true;
    else delete n.disabled;
    changed = true;
  }

  // 关闭本条全部提醒：自动档和手动档一起停，但保留节点，重新打开时能恢复。
  // 追杀时刻不在这里动 —— 它有自己的「这条不追杀」开关。
  const muteRaw = argOf("--mute");
  if (muteRaw !== null) {
    const on = !/^(off|0|false|no)$/i.test(String(muteRaw));
    if (on) {
      for (const n of plan) {
        if (!n || n.kind === CHASE_KIND || n.kind === MUTED_KIND) continue;
        if (n.kind === SHAPE_KIND || n.kind === SUPERVISE_KIND || n.kind === PROMISE_KIND) continue;
        if (!n.disabled) {
          n.disabled = true;
          n.mutedAll = true;
        }
      }
      plan = plan.filter((n) => n.kind !== MUTED_KIND);
      plan.push({ kind: MUTED_KIND, at: MUTED_AT, label: "本条提醒已关闭", sent: true, all: true });
    } else {
      plan = plan.filter((n) => !(n.kind === MUTED_KIND && n.all));
      for (const n of plan) {
        if (n && n.mutedAll) {
          delete n.disabled;
          delete n.mutedAll;
        }
      }
      // 之前先关过自动档的话，节点可能已经不在计划里了，重新打开时补回来
      if (row.due_at && !plan.some((n) => n && /^(?:h\d+|d\d+|today|day0)$/.test(String(n.kind)))) {
        for (const n of buildRemindPlan(row.due_at)) {
          if (!plan.some((x) => x && x.kind === n.kind)) plan.push(n);
        }
      }
    }
    changed = true;
  }

  if (process.argv.includes("--reset")) {
    plan = withShape(buildRemindPlan(row.due_at), shapeOf(plan));
    changed = true;
  }

  plan.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
  if (changed) await savePlan(id, plan);

  const meta = planMeta(plan);
  console.log(
    JSON.stringify(
      {
        id,
        title: row.title,
        due_at: row.due_at,
        autoOff: meta.autoOff,
        customCount: meta.custom.length,
        plan,
      },
      null,
      2
    )
  );
}

/** 通用落库：改哪几列就只 PATCH 哪几列（提醒计划走 savePlan，行内容走这里） */
async function saveRow(id, patch) {
  if (USE_SUPABASE) {
    await sb(`tasks?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return;
  }
  writeLocal(readLocal().map((r) => (r.id === id ? { ...r, ...patch } : r)));
}

/** 取一条任务的行（edit 用）。parent_id / due_text 在老库可能没这两列，取不到就退回最小列 */
async function editRow(id) {
  if (!USE_SUPABASE) return readLocal().find((x) => x.id === id) || null;
  try {
    const rows = await sb(
      "tasks?select=id,title,action,due_at,due_text,remind_plan,status,parent_id&id=eq." + encodeURIComponent(id)
    );
    if (rows && rows.length) return rows[0];
  } catch {
    /* 列不全，退回最小列 */
  }
  const rows = await sb(
    "tasks?select=id,title,action,due_at,remind_plan,status&id=eq." + encodeURIComponent(id)
  );
  return rows && rows.length ? rows[0] : null;
}

/** 这条任务还挂着几个没做完的小任务 —— 有，它就是「容器」，提醒该让给小任务 */
async function aliveKidCount(parentId) {
  try {
    const rows = USE_SUPABASE
      ? await sb("tasks?select=id,status&parent_id=eq." + encodeURIComponent(parentId))
      : readLocal().filter((r) => r.parent_id === parentId);
    return (rows || []).filter((r) => r.status !== "done" && r.status !== "dropped").length;
  } catch {
    return 0;
  }
}

/** 改内容 / 改截止时间。小任务和顶层任务一视同仁 —— 库里它们都是普通行。
 *  截止时间一动，提醒跟着重排：自动档按新时间倒排，用户自己加的、监督哨兵、任务类型都留着。
 *  三种情况例外：
 *    · 带着没做完小任务的「容器」—— 提醒本来就该归小任务，排完还是静默；
 *    · 点过「现在就去做」的 —— 静默期是用户亲口承诺的，承诺保留，只按新时间重挂最后一小时；
 *    · 把截止时间清空的 —— 没什么可倒排的了，自动档关掉，用户自己设的留着。
 */
async function cmdEdit() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs edit <id> [--title 新内容] [--due 时间|--due-clear] [--chase 分钟]");
  const row = await editRow(id);
  if (!row) throw new Error(`没找到 id：${id}`);

  const patch = {};
  const notes = [];

  const ti = process.argv.indexOf("--title");
  if (ti !== -1) {
    const title = String(process.argv[ti + 1] || "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (!title) throw new Error("内容不能空着");
    if (title !== row.title) patch.title = title;
  }

  // 详细说明（action）：允许清空
  const actionRaw = argOf("--action");
  if (actionRaw !== null) {
    const action = String(actionRaw || "").trim().slice(0, 200);
    if (action !== (row.action || "")) patch.action = action || null;
  }

  const clearDue = process.argv.includes("--due-clear");
  const dueRaw = argOf("--due");
  if (clearDue) {
    if (row.due_at) {
      patch.due_at = null;
      patch.due_text = null;
    }
  } else if (dueRaw !== null) {
    // 一句话就算（明晚八点 / 周五 17:30 / 三天后），也兼容前端算好的 ISO
    const w = parseWhen(dueRaw, { mode: "due" });
    if (!w.ok) throw new Error("没听懂这个时间：" + dueRaw + " · " + (w.help || WHEN_HELP));
    if (w.past) throw new Error("这个时间已经过去了：" + w.text + " · 说个晚一点的");
    const at = w.at;
    if (at !== row.due_at) {
      patch.due_at = at;
      patch.due_text = null; // 时间是人改的，原来那句原文就没用了
    }
  }

  if (!Object.keys(patch).length) {
    console.log(JSON.stringify({ id, changed: false, title: row.title, due_at: row.due_at }));
    return;
  }

  if ("due_at" in patch) {
    const kids = await aliveKidCount(id);
    const hadSup = (Array.isArray(row.remind_plan) ? row.remind_plan : []).some(
      (n) => n && n.kind === SUPERVISE_KIND
    );
    if (kids > 0) {
      patch.remind_plan = silentPlan(row.remind_plan);
      notes.push(`它还带着 ${kids} 个没做完的小任务，提醒仍然归小任务`);
    } else if (!patch.due_at) {
      patch.remind_plan = silentPlan(row.remind_plan);
      notes.push("没有截止时间就不会自动提醒了，你自己加的那几条还在");
    } else {
      patch.remind_plan = mergeV2(row.remind_plan, patch.due_at, Date.now());
      notes.push("提醒已按新时间重排，追杀时刻跟着走");
    }
    if (hadSup) notes.push("拉人监督不受影响");
  }

  // 周期任务：强提醒已经取消。老面板/老缓存还会发 --repeat-chase，直接拒绝。
  const repRaw = argOf("--repeat-chase");
  if (repRaw !== null) {
    throw new Error("周期任务不再支持强提醒：每天/每周只在到点时弹温和卡片");
  }

  // 改追杀时刻：只改偏移，时刻按 DDL 重算；晚于新追杀时刻的温和节点直接作废。
  // 单条任务设过之后会带 custom 标记，以后改全局默认不会覆盖它。
  const chaseBase = patch.remind_plan || row.remind_plan || [];
  const dueForChase = "due_at" in patch ? patch.due_at : row.due_at;

  const chaseRaw = argOf("--chase");
  if (chaseRaw !== null) {
    const m = Math.round(Number(chaseRaw));
    if (!Number.isFinite(m) || m < CHASE_MIN_MINUTES || m > CHASE_MAX_MINUTES) {
      throw new Error(`追杀时刻必须在 ${CHASE_MIN_MINUTES} 分钟到 ${CHASE_MAX_MINUTES} 分钟之间`);
    }
    patch.remind_plan = setChaseMinutes(chaseBase, m, dueForChase, Date.now(), { custom: true });
    notes.push(`这条的追杀时刻单独设成「${chaseText(m)}」，优先于全局默认`);
  }

  if (process.argv.includes("--chase-off")) {
    const m = chaseMinutesOf(chaseBase) || chaseDefaults().minutes;
    patch.remind_plan = setChaseMinutes(chaseBase, m, dueForChase, Date.now(), {
      custom: true,
      disabled: true,
    });
    notes.push("这条不再弹追杀，温和提醒照旧");
  }

  if (process.argv.includes("--chase-reset")) {
    const def = chaseDefaults();
    patch.remind_plan = setChaseMinutes(chaseBase, def.minutes, dueForChase, Date.now(), {
      custom: false,
      disabled: !def.enabled,
    });
    notes.push(
      def.enabled
        ? `追杀时刻恢复跟随全局默认（${chaseText(def.minutes)}）`
        : "追杀时刻恢复跟随全局默认（全局现在是关着的）"
    );
  }

  await saveRow(id, patch);

  const plan = patch.remind_plan || row.remind_plan || [];
  console.log(
    JSON.stringify(
      {
        id,
        changed: true,
        title: patch.title || row.title,
        due_at: "due_at" in patch ? patch.due_at : row.due_at,
        remindCount: plan.filter(isReminder).length,
        notes,
      },
      null,
      2
    )
  );
}

/** 把还没完成的任务按「当前节点」重排一遍。
 *  两种情况不动它：
 *    · 点过「现在就去做」的 —— 用户在等最后一小时，别中途把他捞回自动提醒；
 *    · 带着没做完小任务的容器 —— 提醒归小任务，排完仍然静默。
 *  用户自己加的提醒、拉人监督、以及「自动提醒已关闭」，rebuildPlan 都会原样留着。
 */
async function replanAll(nowMs = Date.now()) {
  let done = 0;
  let kept = 0;
  const planFor = (row, hasKids) => {
    if (hasKids) return { plan: silentPlan(row.remind_plan), skip: true };
    if (isPromised(row.remind_plan)) return { plan: null, skip: true };
    return { plan: rebuildPlan(row, nowMs), skip: false };
  };

  if (!USE_SUPABASE) {
    const rows = readLocal();
    const parents = new Set(rows.filter((r) => r.parent_id).map((r) => r.parent_id));
    const next = rows.map((r) => {
      if (r.status === "done" || r.status === "dropped") return r;
      const { plan, skip } = planFor(r, parents.has(r.id));
      if (skip) {
        kept++;
        return plan ? { ...r, remind_plan: plan } : r;
      }
      done++;
      return { ...r, remind_plan: plan };
    });
    writeLocal(next);
    return { done, kept };
  }

  const hasParent = await hasColumn("parent_id");
  const cols = "id,title,due_at,remind_plan,status" + (hasParent ? ",parent_id" : "");
  const rows = (await sb(`tasks?select=${cols}&status=in.(pending,snoozed)`)) || [];
  const kids = hasParent ? (await sb("tasks?select=parent_id&parent_id=not.is.null")) || [] : [];
  const withKids = new Set(kids.map((k) => k.parent_id).filter(Boolean));

  for (const r of rows) {
    const { plan, skip } = planFor(r, withKids.has(r.id));
    if (skip) {
      kept++;
      if (plan) await savePlan(r.id, plan);
      continue;
    }
    done++;
    await savePlan(r.id, plan);
  }
  return { done, kept };
}

/** 看 / 改「自动提醒」的默认节点。
 *  不带参数 = 看；--set "60,30" = 换成这几个点；--reset = 回到出厂默认。
 *  改完顺手把还没完成的任务重排一遍 —— 否则用户改完发现半天没动静，会以为设置没生效。
 */
async function cmdPrefs() {
  const setRaw = argOf("--set");
  const reset = process.argv.includes("--reset");
  const onlyReplan = process.argv.includes("--replan");
  const policyOffsets = (Array.isArray(POLICY.nearNodes) ? POLICY.nearNodes : DEFAULT_NEAR_NODES).map(
    (n) => n.minutes
  );

  if (!setRaw && !reset && !onlyReplan) {
    console.log(
      JSON.stringify(
        {
          offsets: NEAR_NODES.map((n) => n.minutes),
          labels: NEAR_NODES.map((n) => n.label),
          isDefault: readPrefsOffsets() === null,
          defaultOffsets: policyOffsets,
        },
        null,
        2
      )
    );
    return;
  }

  let offsets = null;
  if (setRaw) {
    offsets = normalizeOffsets(String(setRaw).split(/[,，\s]+/));
    if (!offsets.length) {
      throw new Error(
        `提醒节点得在 ${OFFSET_MIN} 分钟到 7 天之间（最多 ${OFFSET_MAX_COUNT} 个），比如 --set "60,30"`
      );
    }
  }

  // --replan 只按「当前节点」重排一遍，不动设置本身 —— 用来把老任务统一到新节奏上
  if (setRaw || reset) {
    writePrefsOffsets(offsets); // null = 把偏好删掉，回到出厂默认
    NEAR_NODES = resolveNearNodes(); // 同一个进程里立刻换上新节点
  }
  const stat = await replanAll();

  console.log(
    JSON.stringify(
      {
        ok: true,
        offsets: NEAR_NODES.map((n) => n.minutes),
        labels: NEAR_NODES.map((n) => n.label),
        isDefault: readPrefsOffsets() === null,
        replanned: stat.done,
        kept: stat.kept,
      },
      null,
      2
    )
  );
}

/** 只重定「追杀节点」，温和节点一动不动。
 *  改设置里的全局默认时用它：不会把发过的温和提醒重新武装一遍（否则会收到重复提醒）。
 */
async function retuneChaseAll(nowMs = Date.now()) {
  const def = chaseDefaults();
  let done = 0;
  let kept = 0;
  const tune = (r) => {
    const plan = Array.isArray(r.remind_plan) ? r.remind_plan : [];
    const old = chaseNodeOf(plan);
    if (!old) {
      kept++;
      return null; // 静默的容器任务 / 没有追杀节点，不动
    }
    if (old.custom) {
      kept++;
      return null; // 这条自己设过，全局默认管不到它
    }
    if (!Number.isFinite(Date.parse(r.due_at || ""))) {
      kept++;
      return null;
    }
    done++;
    return setChaseMinutes(plan, def.minutes, r.due_at, nowMs, {
      custom: false,
      disabled: !def.enabled,
    });
  };

  if (!USE_SUPABASE) {
    const rows = readLocal();
    const next = rows.map((r) => {
      if (r.status === "done" || r.status === "dropped") return r;
      const plan = tune(r);
      return plan ? { ...r, remind_plan: plan } : r;
    });
    writeLocal(next);
    return { done, kept };
  }

  const rows = (await sb("tasks?select=id,due_at,remind_plan,status&status=in.(pending,snoozed)")) || [];
  for (const r of rows) {
    const plan = tune(r);
    if (plan) await savePlan(r.id, plan);
  }
  return { done, kept };
}

/** 设置里的全局默认追杀时刻。
 *  chase-default                    看
 *  chase-default --minutes 90       改成截止前 90 分钟
 *  chase-default --on / --off       打开 / 关掉（关掉只影响没单独设过的任务）
 */
async function cmdChaseDefault() {
  const minutesRaw = argOf("--minutes");
  const on = process.argv.includes("--on");
  const off = process.argv.includes("--off");
  const patch = {};
  if (minutesRaw !== null) {
    const m = Math.round(Number(minutesRaw));
    if (!Number.isFinite(m) || m < CHASE_MIN_MINUTES || m > CHASE_MAX_MINUTES) {
      throw new Error(`追杀时刻必须在 ${CHASE_MIN_MINUTES} 分钟到 ${CHASE_MAX_MINUTES} 分钟之间`);
    }
    patch.minutes = m;
  }
  if (on) patch.enabled = true;
  if (off) patch.enabled = false;

  if (!Object.keys(patch).length) {
    const d = chaseDefaults();
    console.log(
      JSON.stringify({ ok: true, enabled: d.enabled, minutes: d.minutes, text: chaseText(d.minutes) }, null, 2)
    );
    return;
  }

  const d = writeChaseDefaults(patch);
  const stat = await retuneChaseAll();
  console.log(
    JSON.stringify(
      {
        ok: true,
        enabled: d.enabled,
        minutes: d.minutes,
        text: chaseText(d.minutes),
        retuned: stat.done,
        kept: stat.kept,
      },
      null,
      2
    )
  );
}

/** 单条任务的追杀时刻（详情页那个模块用的就是它）。
 *  chase <id>                        看
 *  chase <id> --minutes 120          这条改成截止前 120 分钟（单独设定）
 *  chase <id> --at "2026-11-25T14:00:00+08:00"  按一个具体时刻换算
 *  chase <id> --off                  这条不追杀
 *  chase <id> --reset                恢复跟随全局默认
 */
async function cmdChase() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs chase <id> [--minutes 120 | --at ISO | --off | --reset]");
  const row = await editRow(id);
  if (!row) throw new Error(`没找到 id：${id}`);
  const plan = Array.isArray(row.remind_plan) ? row.remind_plan : [];
  const dueMs = Date.parse(row.due_at || "");
  const now = Date.now();
  const def = chaseDefaults();

  const reset = process.argv.includes("--reset");
  const off = process.argv.includes("--off");
  const minutesRaw = argOf("--minutes");
  const atRaw = argOf("--at");

  if (!reset && !off && minutesRaw === null && atRaw === null) {
    const info = chaseInfo(plan);
    console.log(
      JSON.stringify(
        {
          ok: true,
          id,
          due_at: row.due_at || null,
          chase: info,
          defaults: { enabled: def.enabled, minutes: def.minutes, text: chaseText(def.minutes) },
        },
        null,
        2
      )
    );
    return;
  }

  if (!Number.isFinite(dueMs) && !off && !reset) {
    throw new Error("这条没有截止时间，追杀时刻没法跟着 DDL 算；先给它一个截止");
  }

  let next;
  let note;
  if (off) {
    next = setChaseMinutes(plan, chaseMinutesOf(plan) || def.minutes, row.due_at, now, {
      custom: true,
      disabled: true,
    });
    note = "这条不再弹追杀，温和提醒照旧";
  } else if (reset) {
    next = setChaseMinutes(plan, def.minutes, row.due_at, now, {
      custom: false,
      disabled: !def.enabled,
    });
    note = def.enabled
      ? `恢复跟随全局默认（${chaseText(def.minutes)}）`
      : "恢复跟随全局默认（全局现在是关着的）";
  } else {
    let m;
    if (minutesRaw !== null) {
      m = Math.round(Number(minutesRaw));
    } else {
      const at = Date.parse(atRaw);
      if (!Number.isFinite(at)) throw new Error("没看懂这个时刻：" + atRaw);
      if (!Number.isFinite(dueMs)) throw new Error("这条没有截止时间，没法按时刻换算");
      m = Math.round((dueMs - at) / 60e3);
      if (m < CHASE_MIN_MINUTES) throw new Error("这个时刻离截止太近了，最少提前 5 分钟");
      if (m > CHASE_MAX_MINUTES) throw new Error("这个时刻太早了，最多提前 7 天");
    }
    if (!Number.isFinite(m) || m < CHASE_MIN_MINUTES || m > CHASE_MAX_MINUTES) {
      throw new Error(`追杀时刻必须在 ${CHASE_MIN_MINUTES} 分钟到 ${CHASE_MAX_MINUTES} 分钟之间`);
    }
    next = setChaseMinutes(plan, m, row.due_at, now, { custom: true, disabled: false });
    note = `这条单独设成 ${chaseText(m)}，优先于全局默认`;
  }

  await savePlan(id, next);
  const info = chaseInfo(next);
  console.log(
    JSON.stringify(
      {
        ok: true,
        id,
        note,
        due_at: row.due_at || null,
        chase: info,
        defaults: { enabled: def.enabled, minutes: def.minutes, text: chaseText(def.minutes) },
      },
      null,
      2
    )
  );
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "save") return cmdSave();
  if (cmd === "meta") return cmdMeta();
  if (cmd === "steps") return cmdSteps();
  if (cmd === "subtasks") return cmdSubtasks();
  if (cmd === "habit") return cmdHabit();
  if (cmd === "list") return cmdList();
  if (cmd === "dnd") return cmdDnd();
  if (cmd === "due") return cmdDue();
  if (cmd === "replan") return cmdReplan();
async function cmdTrash() {
  if (USE_SUPABASE) {
    const rows = await sb(
      "tasks?select=id,title,due_at,status,updated_at,parent_id&status=eq.dropped&order=updated_at.desc&limit=100"
    );
    console.log(JSON.stringify(rows || []));
  } else {
    const rows = readLocal()
      .filter((r) => r.status === "dropped")
      .map((r) => ({ ...r, deleted_at: r.deleted_at || r.updated_at || null }))
      .sort((a, b) => {
        const am = Date.parse(a.deleted_at || "");
        const bm = Date.parse(b.deleted_at || "");
        if (Number.isFinite(am) && Number.isFinite(bm)) return bm - am;
        if (Number.isFinite(am)) return -1;
        if (Number.isFinite(bm)) return 1;
        return 0;
      });
    console.log(JSON.stringify(rows));
  }
}

async function cmdRestore() {
  const id = process.argv[3];
  if (!id) throw new Error("用法：tasks.mjs restore <id>");
  if (USE_SUPABASE) {
    let ids = [id];
    if (await hasColumn("parent_id")) {
      const kids = (await sb("tasks?select=id&parent_id=eq." + encodeURIComponent(id) + "&status=eq.dropped")) || [];
      ids = [id, ...kids.map((k) => k.id)];
    }
    await sb("tasks?id=in.(" + ids.map(encodeURIComponent).join(",") + ")", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "pending", updated_at: new Date().toISOString() }),
    });
    console.log(ids.length > 1 ? `已恢复 ${id}（连带 ${ids.length - 1} 个小任务）` : `已恢复 ${id}`);
  } else {
    const rows = readLocal();
    let n = 0;
    for (const r of rows) {
      if (r.id === id || r.parent_id === id) {
        r.status = "pending";
        r.deleted_at = null;
        r.updated_at = new Date().toISOString();
        n++;
      }
    }
    writeLocal(rows);
    console.log(n ? `已恢复 ${id}` : "没找到这条 id");
  }
}

  if (cmd === "trash") return cmdTrash();
  if (cmd === "restore") return cmdRestore();
  if (cmd === "delete") return cmdDelete();
  if (cmd === "done") return cmdDone();
  if (cmd === "undone") return cmdUndone();
  if (cmd === "digest") return cmdDigest();
  if (cmd === "status") return cmdStatus();
  if (cmd === "purge-done") return cmdPurgeDone();
  if (cmd === "purge-trash") return cmdPurgeTrash();
  if (cmd === "purge-overdue") return cmdPurgeOverdue();
  if (cmd === "snooze") return cmdSnooze();
  if (cmd === "promise") return cmdPromise();
  if (cmd === "remind") return cmdRemind();
  if (cmd === "chase") return cmdChase();
  if (cmd === "chase-default") return cmdChaseDefault();
  if (cmd === "edit") return cmdEdit();
  if (cmd === "prefs") return cmdPrefs();
  if (cmd === "shape") return cmdShape();
  console.log(
    "用法：tasks.mjs <save|list|due|replan|steps|subtasks|habit|done|snooze|promise|remind|edit|prefs|delete> [...]"
  );
}

main().catch((e) => {
  console.error("出错：", e.message);
  process.exit(1);
});
