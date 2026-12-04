#!/usr/bin/env node
/**
 * notify.mjs —— 到期了还没完成，替你去告诉那个监督人
 *
 * 做的事情很窄：
 *   1. 找出「拉过人监督、填了邮箱、已经过了承诺时间、还没通知过、而且没完成」的任务
 *   2. 发一封邮件过去
 *   3. 在哨兵节点上盖一个 notified: true，保证只发一次
 *
 * 邮件走 SMTP 直连（465 SSL / 587 STARTTLS），没有第三方 SDK、没有中间服务。
 * 凭证放 ddl-guard/.env：SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM
 *
 * 用法：
 *   node notify.mjs check        查一轮并发送（alarm 每 5 分钟调一次）
 *   node notify.mjs test a@b.com 发一封测试信，确认配置对不对
 */
import tls from "node:tls";
import net from "node:net";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const ENV_FILE = join(WORKSPACE, "ddl-guard", ".env");
const LOG_FILE = join(WORKSPACE, "ddl-guard", "data", "notify.log");
const SUPERVISE_KIND = "supervise";

function envGet(key) {
  if (process.env[key]) return process.env[key].trim();
  if (!existsSync(ENV_FILE)) return "";
  const raw = readFileSync(ENV_FILE, "utf8");
  const m = raw.match(new RegExp("^" + key + "=(.*)$", "m"));
  return m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
}

const SB_URL = envGet("SUPABASE_URL").replace(/\/+$/, "");
const SB_KEY = envGet("SUPABASE_SERVICE_ROLE_KEY") || envGet("SUPABASE_KEY");

function log(msg) {
  const line = `[${new Date().toLocaleString("zh-CN", { hour12: false })}] ${msg}\n`;
  process.stdout.write(line);
  try {
    appendFileSync(LOG_FILE, line, "utf8");
  } catch {}
}

/* ---------------- 极简 SMTP ---------------- */

function b64(s) {
  return Buffer.from(s, "utf8").toString("base64");
}

function mimeHeader(str) {
  // 非 ASCII 一律按 RFC 2047 编码，否则中文主题会变成一堆问号
  if (/^[\x20-\x7E]*$/.test(str)) return str;
  return "=?UTF-8?B?" + b64(str) + "?=";
}

async function smtpSend({ host, port, user, pass, from, to, subject, text }) {
  const secure = Number(port) === 465;
  const sock = secure ? tls.connect({ host, port: Number(port), servername: host }) : net.connect({ host, port: Number(port) });

  let buf = "";
  let waiter = null;

  const onData = (d) => {
    buf += d.toString("utf8");
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };

  const closed = new Promise((_, rej) => {
    sock.once("error", rej);
  });
  closed.catch(() => {});
  sock.on("data", onData);

  const readResponse = () =>
    new Promise((res, rej) => {
      const check = () => {
        const lines = buf.split("\r\n").filter(Boolean);
        if (!lines.length) return false;
        const last = lines[lines.length - 1];
        if (!/^\d{3} /.test(last)) return false;
        const code = Number(last.slice(0, 3));
        buf = buf.slice(buf.indexOf(last) + last.length + 2);
        res({ code, text: lines.join("\n") });
        return true;
      };
      if (check()) return;
      waiter = () => {
        if (!check()) waiter = () => {};
      };
      setTimeout(() => rej(new Error("SMTP 响应超时")), 30000);
    });

  const cmd = async (line, expect) => {
    sock.write(line + "\r\n");
    const r = await readResponse();
    if (expect && r.code !== expect) throw new Error(`SMTP 期望 ${expect}，实际 ${r.code}: ${r.text.slice(0, 160)}`);
    return r;
  };

  try {
    if (!secure) {
      // 587：先 EHLO，再 STARTTLS 升到加密
      await new Promise((res, rej) => {
        sock.once("connect", res);
        sock.once("error", rej);
      });
    } else {
      await new Promise((res, rej) => {
        sock.once("secureConnect", res);
        sock.once("error", rej);
      });
    }

    await readResponse(); // 220
    let r = await cmd("EHLO ddl-guard", null);
    if (r.code !== 250) throw new Error("EHLO 失败：" + r.text.slice(0, 160));

    if (!secure) {
      await cmd("STARTTLS", 220).catch(async () => {
        // 有些服务器不认 STARTTLS，继续明文（只在本地/可信网络）
      });
    }

    await cmd("AUTH LOGIN", 334);
    await cmd(b64(user), 334);
    await cmd(b64(pass), 235);

    const from2 = from || user;
    await cmd(`MAIL FROM:<${from2}>`, 250);
    await cmd(`RCPT TO:<${to}>`, 250);
    await cmd("DATA", 354);

    // Message-ID / Date 是反垃圾系统眼里的"这是封正规邮件"的基础凭证，
    // 缺了这两个头，Gmail、Outlook 基本直接判垃圾。
    const fromDomain = (from2.split("@")[1] || "localhost").replace(/[>\s]/g, "");
    const msgId = `<${Date.now()}.${Math.random().toString(36).slice(2, 10)}@${fromDomain}>`;

    const body = [
      `From: ${mimeHeader("DDL Guard")} <${from2}>`,
      `To: <${to}>`,
      `Reply-To: <${from2}>`,
      `Subject: ${mimeHeader(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${msgId}`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      b64(text),
    ].join("\r\n");

    sock.write(body + "\r\n.\r\n");
    const done = await readResponse();
    if (done.code !== 250) throw new Error("发送失败：" + done.text.slice(0, 160));

    sock.write("QUIT\r\n");
    sock.end();
    return true;
  } catch (e) {
    try { sock.destroy(); } catch {}
    throw e;
  }
}

/* ---------------- 检查 + 发送 ---------------- */

function smtpConfig() {
  const host = envGet("SMTP_HOST");
  const port = envGet("SMTP_PORT") || "465";
  const user = envGet("SMTP_USER");
  const pass = envGet("SMTP_PASS");
  const from = envGet("SMTP_FROM") || user;
  return { host, port, user, pass, from, ready: Boolean(host && user && pass) };
}

/**
 * Brevo（原 Sendinblue）走 HTTP API，不碰 SMTP。
 * 它的服务器有 DKIM 签名、IP 有自己的信誉，Gmail / Outlook 不容易判垃圾；
 * 免费额度 300 封/天。发件邮箱必须先到 Brevo 后台验证一遍。
 */
async function brevoSend({ apiKey, senderEmail, senderName, to, subject, text }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: senderName || "DDL Guard", email: senderEmail },
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 240);
    throw new Error(`Brevo ${res.status}：${detail}`);
  }
  return true;
}

/**
 * 选通道：配了 BREVO_API_KEY 就走 Brevo，否则退回 SMTP，都没有就跳过。
 * 返回的 mode 会写进日志，方便判断这封信是从哪条路出去的。
 */
function mailConfig() {
  const apiKey = envGet("BREVO_API_KEY");
  const smtp = smtpConfig();
  if (apiKey) {
    const senderEmail = envGet("BREVO_SENDER") || smtp.from;
    return { mode: "brevo", ready: Boolean(senderEmail), apiKey, senderEmail, senderName: "DDL Guard", from: senderEmail };
  }
  if (smtp.ready) return { mode: "smtp", ready: true, ...smtp };
  return { mode: "none", ready: false };
}

async function sendMail(cfg, { to, subject, text }) {
  if (cfg.mode === "brevo") {
    return brevoSend({ apiKey: cfg.apiKey, senderEmail: cfg.senderEmail, senderName: cfg.senderName, to, subject, text });
  }
  return smtpSend({ host: cfg.host, port: cfg.port, user: cfg.user, pass: cfg.pass, from: cfg.from, to, subject, text });
}

async function sb(path, init = {}) {
  const res = await fetch(SB_URL + path, {
    ...init,
    headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

function bjText(iso) {
  const d = new Date(iso);
  const p = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t)?.value || "";
  return `${g("month")}月${g("day")}日 ${g("hour")}:${g("minute")}`;
}

function mailText(task, sup) {
  const name = sup.name || "监督人";
  // 同上：信里写的「约定时间」也要跟着最新的 due_at 走
  const when = bjText(task.due_at || sup.deadline);
  const base = envGet("SUPERVISE_BASE").replace(/\/+$/, "");
  const link = base && sup.token ? `${base}/#t=${encodeURIComponent(sup.token)}` : "";
  return [
    `${name}，你好：`,
    "",
    `你之前答应帮忙监督的这件事，到现在还没做完。`,
    "",
    `任务：${task.title}`,
    `约定时间：${when}`,
    ...(link ? ["", `监督页：${link}`] : []),
    "",
    `用他自己的话说，就是——「你的朋友又鸽了」。`,
    "",
    "如果你愿意，可以去催他一下。",
    "",
    "—— DDL Guard",
  ].join("\n");
}

async function check() {
  const cfg = mailConfig();
  if (!cfg.ready) {
    log("跳过：还没有邮件通道（配 BREVO_API_KEY，或 SMTP_HOST/SMTP_USER/SMTP_PASS）");
    return { sent: 0, skipped: "no-mail-config" };
  }

  const rows = await sb(`/rest/v1/tasks?select=*&status=in.(pending,snoozed)`);
  const now = Date.now();
  let sent = 0;

  for (const t of rows || []) {
    const plan = Array.isArray(t.remind_plan) ? t.remind_plan : [];
    const idx = plan.findIndex((n) => n && n.kind === SUPERVISE_KIND);
    if (idx < 0) continue;
    const sup = plan[idx];
    if (sup.notified) continue;
    if (!sup.email) continue;

    // 用任务当前的 due_at，别用 sup.deadline —— 后者是拉监督时的快照，
    // 用户改了截止时间它不会跟着变，会导致「新时间到了却不发信」。
    const dl = Date.parse(t.due_at || sup.deadline);
    if (!Number.isFinite(dl) || dl > now) continue;

    try {
      await sendMail(cfg, {
        to: sup.email,
        subject: `你的朋友又鸽了：${t.title}`,
        text: mailText(t, sup),
      });
      const nextPlan = plan.map((n, i) => (i === idx ? { ...n, notified: true, notifiedAt: new Date().toISOString() } : n));
      await sb(`/rest/v1/tasks?id=eq.${encodeURIComponent(t.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ remind_plan: nextPlan }),
      });
      sent++;
      log(`已通知 ${sup.email}（${cfg.mode}）：${t.title}`);
    } catch (e) {
      log(`发送失败（${t.title}）：${e.message}`);
    }
  }
  return { sent };
}

/* ---------------- CLI ---------------- */

const cmd = process.argv[2] || "check";

if (cmd === "test") {
  const to = process.argv[3];
  const cfg = mailConfig();
  if (!cfg.ready) {
    console.error("还没配邮件通道：往 ddl-guard/.env 里加 BREVO_API_KEY + BREVO_SENDER，或 SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS");
    process.exit(1);
  }
  if (!to) {
    console.error("用法：node notify.mjs test <收件邮箱>");
    process.exit(1);
  }
  await sendMail(cfg, {
    to,
    subject: "DDL Guard 邮件通道测试",
    text: "如果你收到这封，说明「到点通知监督人」这条链路是通的。",
  });
  console.log(`已发送到 ${to}（通道：${cfg.mode}）`);
} else {
  try {
    const r = await check();
    console.log(JSON.stringify(r));
  } catch (e) {
    log("检查失败：" + e.message);
    process.exit(1);
  }
}
