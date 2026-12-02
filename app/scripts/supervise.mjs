#!/usr/bin/env node
/**
 * supervise.mjs —— 「拉人监督」
 *
 * 分工：
 *   1. 算这条任务现在的进度（子任务完成比例优先，其次步骤，最后 0%）
 *   2. 让模型写一段发给朋友的求助话（模型挂了就用模板兜底，不许因此失败）
 *   3. 生成一个 token，把「监督人 / 邮箱 / 承诺时间」写进 remind_plan 的 supervise 哨兵
 *   4. 页面由 panel.mjs 的只读端口渲染（/s/<token>），外面再套一层隧道
 *
 * 为什么不把 HTML 传到 Supabase Storage：实测它对 .html 一律强制
 * `Content-Type: text/plain`（安全策略，防公开桶做钓鱼页），浏览器只会显示源码。
 * 放在本机渲染还能顺带解决「进度是实时的」这件事。
 *
 * 用法（CLI 自测）：
 *   node supervise.mjs create --task <id> --name 老王 [--email a@b.com]
 *   node supervise.mjs list
 */
import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";
import { chat } from "./llm.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const ENV_FILE = join(WORKSPACE, "ddl-guard", ".env");
const STEPS_FILE = join(WORKSPACE, "ddl-guard", "data", "steps.json");
const SUPERVISE_KIND = "supervise";
const SUPERVISE_AT = "0001-01-01T00:00:00.000Z";

/* ---------------- Supabase ---------------- */

export function envGet(key) {
  if (process.env[key]) return process.env[key].trim();
  if (!existsSync(ENV_FILE)) return "";
  const raw = readFileSync(ENV_FILE, "utf8");
  const m = raw.match(new RegExp("^" + key + "=(.*)$", "m"));
  return m ? m[1].trim() : "";
}

const SB_URL = envGet("SUPABASE_URL").replace(/\/+$/, "");
const SB_KEY = envGet("SUPABASE_SERVICE_ROLE_KEY") || envGet("SUPABASE_KEY");

function sbHeaders(extra = {}) {
  return { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, ...extra };
}

async function sb(path, init = {}) {
  const res = await fetch(SB_URL + path, { ...init, headers: sbHeaders(init.headers || {}) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 240)}`);
  return text ? JSON.parse(text) : null;
}

/* ---------------- 数据 ---------------- */

async function getTask(id) {
  const rows = await sb(`/rest/v1/tasks?id=eq.${encodeURIComponent(id)}&select=*`);
  if (!rows || !rows.length) throw new Error("任务不存在");
  return rows[0];
}

async function getKids(id) {
  try {
    return (await sb(`/rest/v1/tasks?parent_id=eq.${encodeURIComponent(id)}&select=id,status`)) || [];
  } catch {
    return [];
  }
}

function readStepMap() {
  try {
    return JSON.parse(readFileSync(STEPS_FILE, "utf8")) || {};
  } catch {
    return {};
  }
}

export function progressOf(task, kids, stepMap) {
  if (task.status === "done") return { pct: 100, basis: "任务已完成" };
  if (kids && kids.length) {
    const done = kids.filter((k) => k.status === "done" || k.status === "dropped").length;
    return { pct: Math.round((done / kids.length) * 100), basis: `${done}/${kids.length} 个小任务` };
  }
  const arr = stepMap && stepMap[task.id];
  if (Array.isArray(arr) && arr.length) {
    const done = arr.filter((s) => s && s.done).length;
    return { pct: Math.round((done / arr.length) * 100), basis: `${done}/${arr.length} 个步骤` };
  }
  return { pct: 0, basis: "还没开始" };
}

/** 按 token 反查监督请求；任务少，直接全量扫一遍比拼 jsonb 查询更省事 */
export async function viewByToken(token) {
  if (!token || !/^[A-Za-z0-9_-]{6,32}$/.test(token)) return null;
  const rows = await sb(`/rest/v1/tasks?select=*`);
  for (const r of rows || []) {
    if (r.status === "dropped") continue;
    const n = (r.remind_plan || []).find((x) => x && x.kind === SUPERVISE_KIND && x.token === token);
    if (!n) continue;
    // 被监督的是某个小任务时，进度就是这一段自己的成败，不掺整体
    let p;
    if (r.parent_id) {
      p = r.status === "done" ? { pct: 100, basis: "已完成" } : { pct: 0, basis: "还没完成" };
    } else {
      p = progressOf(r, await getKids(r.id), readStepMap());
    }
    return { task: r, sup: n, pct: p.pct, basis: p.basis };
  }
  return null;
}

/* ---------------- 时间 ---------------- */

export function bjText(iso) {
  if (!iso) return "尽快";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "尽快";
  const p = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t)?.value || "";
  return `${g("month")}月${g("day")}日 ${g("weekday")} ${g("hour")}:${g("minute")}`;
}

/* ---------------- 文案 ---------------- */

function fallbackMessage(task, name, deadlineText) {
  return `我这边有件事一直拖着：「${task.title}」，想在 ${deadlineText} 前弄完，怕自己又摸鱼，能不能帮我盯一下？到点没搞完我会让你知道的，谢了。`;
}

async function makeMessage(task, name, deadlineText) {
  const prompt = [
    "你在替一个大学生写一段发给朋友的话，目的是请他监督自己按时完成一件任务。",
    "要求：",
    "- 口语、轻松、带一点自嘲，不要客套话，不要「亲爱的」",
    "- 必须带上任务名和截止时间",
    "- 明确说出「帮我盯一下」的意思",
    "- 不要提「AI」「系统」「链接」「邮件」这些词",
    "- 60 到 90 个字，一段话，不要换行，不要引号",
    "",
    "任务：" + task.title,
    task.action ? "要做的事：" + task.action : "",
    "截止：" + deadlineText,
    name ? "对方称呼：" + name : "对方是一个朋友",
    "",
    "只输出这段话本身。",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const r = await chat(
      [
        { role: "system", content: "你只输出一段话，不解释，不加标题。" },
        { role: "user", content: prompt },
      ],
      { maxTokens: 1200, temperature: 0.9 }
    );
    let t = String(r.content || "").trim();
    t = t.replace(/^["'「『]+|["'」』]+$/g, "").replace(/\s*\n+\s*/g, " ").trim();
    if (t.length < 15) throw new Error("文案太短");
    return { text: t, by: "model" };
  } catch {
    return { text: fallbackMessage(task, name, deadlineText), by: "template" };
  }
}

/* ---------------- 监督页 ---------------- */

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function renderPage({ task, sup, pct, basis }) {
  const done = task.status === "done";
  const title = esc(task.title);
  const deadline = esc(bjText(task.due_at));
  const barColor = done ? "#3fbf7f" : "#ff5a3c";
  // 这一页是「给监督人看的一句承诺」，主语用第一人称；
  // 用户填的监督人姓名不上页面（它只在到点没完成时发的那封邮件里出现一次）。
  const note = done
    ? `已经按时完成了这件事，不用你操心了。`
    : `如果到点还没完成，系统会给你发一封邮件，把这事告诉你。`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="30">
<title>监督请求 · ${title}</title>
<style>
  :root{--bg:#0e0e10;--fg:#f2f2f4;--dim:#8d8d96;--line:#232327}
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{
    background:radial-gradient(900px 600px at 50% -10%,#1b1b20 0%,var(--bg) 55%);
    color:var(--fg);
    font:400 16px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
    display:flex;flex-direction:column;align-items:center;justify-content:center;
    padding:28px 20px;min-height:100vh;overflow-x:hidden;
  }
  main{width:100%;max-width:520px}
  .k{display:inline-block;font-size:11px;letter-spacing:.18em;color:var(--dim);
     border:1px solid var(--line);border-radius:999px;padding:3px 10px;margin-bottom:22px}
  h1{font-size:17px;font-weight:400;line-height:1.8;color:var(--dim);margin:0 0 6px}
  h1 b{color:var(--fg);font-weight:600}
  .title{font-size:26px;font-weight:650;line-height:1.4;margin:14px 0 26px;letter-spacing:-.01em;word-break:break-word}
  .title:before{content:"「";color:var(--dim);font-weight:400}
  .title:after{content:"」";color:var(--dim);font-weight:400}
  .bar{height:7px;border-radius:999px;background:#1c1c21;overflow:hidden;margin-bottom:9px}
  .bar i{display:block;height:100%;border-radius:999px;background:${barColor};width:${pct}%}
  .row{display:flex;justify-content:space-between;font-size:12.5px;color:var(--dim);margin-bottom:28px}
  .row b{color:var(--fg);font-weight:600;font-size:13px}
  .note{font-size:14px;color:var(--dim);line-height:1.9;border-left:2px solid var(--line);padding-left:14px;margin:0}
  footer{margin-top:46px;font-size:11px;color:#4a4a52;letter-spacing:.12em}
</style>
</head>
<body>
<main>
  <div class="k">监督请求</div>
  <h1>我承诺，在 <b>${deadline}</b> 前完成</h1>
  <div class="title">${title}</div>
  <div class="bar"><i></i></div>
  <div class="row"><span>目前进度 ${pct}% · ${esc(basis)}</span><span>${done ? "已完成" : "还在路上"}</span></div>
  <p class="note">${note}</p>
</main>
<footer>DDL GUARD</footer>
</body>
</html>`;
}

/* ---------------- 主流程 ---------------- */

export async function createSupervision({ taskId, name = "", email = "" }) {
  if (!SB_URL || !SB_KEY) throw new Error("缺少 Supabase 配置");

  const task = await getTask(taskId);
  if (task.status === "done") throw new Error("这条已经完成了，不用拉监督");
  if (!task.due_at) throw new Error("先给它设个截止时间，监督才有意义");

  const kids = await getKids(taskId);
  const { pct } = progressOf(task, kids, readStepMap());
  const deadlineText = bjText(task.due_at);

  const plan = Array.isArray(task.remind_plan) ? task.remind_plan : [];
  // 改称呼 / 邮箱是「保存」，不是重发：链接沿用，已经发出去的那条不会失效
  const old = plan.find((n) => n && n.kind === SUPERVISE_KIND);
  const token = old && old.token ? old.token : randomBytes(9).toString("base64url");
  const msg = await makeMessage(task, name, deadlineText);
  const sup = {
    kind: SUPERVISE_KIND,
    at: SUPERVISE_AT,
    label: name ? `监督人：${name}` : "已拉人监督",
    sent: true,
    token,
    name,
    email,
    deadline: task.due_at,
    notified: false,
    createdAt: new Date().toISOString(),
  };
  const nextPlan = [...plan.filter((n) => !(n && n.kind === SUPERVISE_KIND)), sup];

  await sb(`/rest/v1/tasks?id=eq.${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ remind_plan: nextPlan }),
  });

  return {
    ok: true,
    token,
    path: "/s/" + token,
    message: msg.text,
    messageBy: msg.by,
    deadlineText,
    progress: pct,
    taskTitle: task.title,
    hasEmail: Boolean(email),
  };
}

/** 某条任务当前的监督状态（面板打开弹窗用） */
export async function supervisionOf(taskId) {
  const task = await getTask(taskId);
  const plan = Array.isArray(task.remind_plan) ? task.remind_plan : [];
  const n = plan.find((x) => x && x.kind === SUPERVISE_KIND);

  // 大任务：把每个小任务各自的监督情况一起带出来，否则用户会以为「没人盯」
  let childSups = [];
  let targets = [];
  let childCount = 0;
  try {
    const kids =
      (await sb(
        `/rest/v1/tasks?parent_id=eq.${encodeURIComponent(taskId)}&select=id,title,due_at,status,remind_plan&order=due_at.asc`
      )) || [];
    childCount = kids.filter((k) => k.status !== "done" && k.status !== "dropped").length;
    childSups = kids
      .map((k) => {
        const s = (Array.isArray(k.remind_plan) ? k.remind_plan : []).find(
          (x) => x && x.kind === SUPERVISE_KIND
        );
        return s ? { id: k.id, title: k.title, name: s.name || "", email: s.email || "" } : null;
      })
      .filter(Boolean);
    targets = kids
      .filter((k) => k.status !== "done" && k.status !== "dropped")
      .map((k) => ({
        id: k.id,
        title: k.title,
        when: bjText(k.due_at),
        pickable: Boolean(k.due_at),
      }));
  } catch {}

  return {
    id: task.id,
    exists: Boolean(n),
    taskTitle: task.title,
    deadline: task.due_at || "",
    deadlineText: bjText(task.due_at),
    token: n ? n.token : "",
    name: n ? n.name || "" : "",
    email: n ? n.email || "" : "",
    notified: n ? Boolean(n.notified) : false,
    childCount,
    childSups,
    targets,
  };
}

export async function listSupervisions() {  const rows = await sb(`/rest/v1/tasks?select=id,title,status,due_at,remind_plan&status=in.(pending,snoozed)`);
  const out = [];
  for (const r of rows || []) {
    const n = (r.remind_plan || []).find((x) => x && x.kind === SUPERVISE_KIND);
    if (n) out.push({ id: r.id, title: r.title, due_at: r.due_at, token: n.token, name: n.name, email: n.email, notified: n.notified });
  }
  return out;
}

/** 撤销监督：只摘掉哨兵，任务本身不动；已经发过的邮件收不回，但以后不会再发 */
export async function cancelSupervision(taskId) {
  if (!taskId) throw new Error("缺少任务 id");
  const task = await getTask(taskId);
  const plan = Array.isArray(task.remind_plan) ? task.remind_plan : [];
  const next = plan.filter((n) => !(n && n.kind === SUPERVISE_KIND));
  if (next.length === plan.length) return { ok: true, removed: 0 };
  await sb(`/rest/v1/tasks?id=eq.${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ remind_plan: next }),
  });
  return { ok: true, removed: plan.length - next.length };
}

/* ---------------- CLI ---------------- */

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d = "") => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : d;
  };
  const cmd = process.argv[2];
  try {
    if (cmd === "create") {
      const r = await createSupervision({ taskId: arg("--task"), name: arg("--name"), email: arg("--email") });
      console.log(JSON.stringify(r, null, 2));
    } else if (cmd === "list") {
      console.log(JSON.stringify(await listSupervisions(), null, 2));
    } else {
      console.log("用法：create --task <id> --name <称呼> [--email <邮箱>] | list");
    }
  } catch (e) {
    console.error("失败：" + e.message);
    process.exit(1);
  }
}
