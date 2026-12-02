#!/usr/bin/env node
/**
 * tunnel.mjs —— 把本机的只读监督页口（47824）临时挂到公网
 *
 * 用 cloudflared 的免登录 quick tunnel：不需要账号、不需要域名，
 * 起来就得到一个 https://xxx.trycloudflare.com 的地址，任何人点开都能看。
 *
 * 注意：这是临时隧道，cloudflared 进程一停、或者换一次启动，地址就会变。
 * 生成监督链接时用它，是为了让对方现在就能打开；长期固定地址要换成自有域名或 Edge Function。
 *
 * 用法：
 *   node tunnel.mjs start    起隧道（已有可用地址则复用）
 *   node tunnel.mjs status   看当前地址
 *   node tunnel.mjs stop     停掉
 */
import { spawn, execFileSync } from "node:child_process";
import { setDefaultResultOrder } from "node:dns";
import { Resolver } from "node:dns/promises";
import { writeFileSync, readFileSync, existsSync, unlinkSync, appendFileSync, renameSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

// 这台机器有 IPv6 地址但走不通（校园网常见）：不指定顺序的话，fetch 会先试 IPv6、
// 卡到超时。统一先走 IPv4。
setDefaultResultOrder("ipv4first");

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const BIN = join(WORKSPACE, "ddl-guard", "bin", "cloudflared.exe");
const PORT = Number(process.env.DDLG_PUB_PORT || 47824);
const URL_FILE = join(WORKSPACE, "ddl-guard", "data", "tunnel.json");
const LOG_FILE = join(WORKSPACE, "ddl-guard", "data", "tunnel.log");
const CF_LOG = join(WORKSPACE, "ddl-guard", "data", "cloudflared.log");

function readCur() {
  try {
    return JSON.parse(readFileSync(URL_FILE, "utf8"));
  } catch {
    return null;
  }
}

/** 收掉一个隧道进程（连带它的子进程）。收不掉就算了，不值得在这里抛错 */
function kill(pid) {
  if (!pid) return;
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } catch {}
}

function alive(pid) {
  if (!pid) return false;
  try {
    const out = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], { encoding: "utf8", windowsHide: true });
    return out.includes(String(pid));
  } catch {
    return false;
  }
}

/**
 * 本机 DNS 解析不了的时候，用公共 DNS 再问一次。
 *
 * 手机热点、校园网的 DNS 经常解析不了 *.trycloudflare.com 这种随机子域，
 * 结果是：隧道明明建成了、地址在公网上也是真发布的，Cloudflare 也把请求路由到了你这里，
 * 只有「你自己这台机器」查不到那个名字。看着像隧道坏了，其实别人打得开。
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

/**
 * 探一次，并把「为什么没成」分出来。
 *
 * ENOTFOUND 值得单独认出来：那是域名压根没发布（NXDOMAIN），再等也没用 ——
 * 实测短时间连着建好几次隧道之后，Cloudflare 会给你一个注册得上、
 * 但 DNS 根本不发布的域名。跟「隧道正在生效、边缘暂时回 530」是两回事。
 *
 * 但 ENOTFOUND 也分两种：一种是真的没发布，一种是只有本机 DNS 查不到。
 * 后者必须放行，否则会把一条好用的隧道当成失败杀掉。
 */
async function probeDetail(url, ms = 8000) {
  try {
    const r = await fetch(url.replace(/\/+$/, "") + "/health", { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return "pending"; // 530：隧道还在生效，等等就好
    return (await r.text()).includes("ok") ? "live" : "pending";
  } catch (e) {
    if (e.cause && e.cause.code === "ENOTFOUND") {
      let host = "";
      try { host = new URL(url).hostname; } catch {}
      if (host && (await publiclyResolvable(host))) return "live-external";
      return "nxdomain";
    }
    return "pending";
  }
}

async function localHealth() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * 两种连法，先稳后快。
 *
 * 校园网/公司网里 QUIC（UDP 7844）和 IPv6 经常被挡，症状很误导人：
 * 域名分到了、DNS 也解析得动，但 Cloudflare 边缘一律回 530，
 * 日志里刷 "Unauthorized: Tunnel not found" —— 看起来像地址坏了，其实是连法被挡。
 * 实测：加上 --protocol http2 --edge-ip-version 4 立刻就 Registered tunnel connection。
 */
const ATTEMPTS = [
  { label: "http2 + IPv4", extra: ["--protocol", "http2", "--edge-ip-version", "4"] },
  { label: "默认（QUIC）", extra: [] },
];

function tail(from = 0) {
  try {
    return readFileSync(CF_LOG).slice(from).toString("utf8").slice(-8000);
  } catch {
    return "";
  }
}

/** 用一种连法试着建隧道。成不成都不留垃圾：不成的话进程当场收掉 */
async function attempt(extra) {
  // 从当前文件末尾接着写，而不是清空：上一次尝试的日志留着才能查为什么失败。
  // 用偏移量而不是清空，还有个好处 —— 不会把上一轮残留的地址误读成这一轮的。
  let offset = 0;
  try { offset = statSync(CF_LOG).size; } catch {}

  const child = spawn(
    BIN,
    ["tunnel", "--url", `http://127.0.0.1:${PORT}`, "--no-autoupdate", "--logfile", CF_LOG, "--loglevel", "info", ...extra],
    { cwd: WORKSPACE, detached: true, windowsHide: true, stdio: "ignore" }
  );
  child.unref();

  let url = null;
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const m = tail(offset).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m) {
      url = m[0];
      break;
    }
  }
  if (!url) {
    kill(child.pid);
    return null;
  }

  // 刚建出来时会有一段时间本机连不上，等一下就好（实测约 10 秒后会从 530 变成 200）。
  // 但如果连着几次都是 ENOTFOUND，说明这个域名没救了，早点收手别让用户干等。
  let nx = 0;
  for (let i = 0; i < 12; i++) {
    const s = await probeDetail(url);
    if (s === "live" || s === "live-external") {
      return {
        url,
        pid: child.pid,
        startedAt: new Date().toISOString(),
        live: s === "live",
        // 本机 DNS 查不到、公网上查得到：地址对别人有效，对这台机器无效
        externalOnly: s === "live-external",
      };
    }
    if (s === "nxdomain" && ++nx >= 3) {
      kill(child.pid);
      return { failed: "nxdomain" };
    }
    await new Promise((r) => setTimeout(r, 4000));
  }

  // 光从日志里正则抓到地址不算数：见上面 ATTEMPTS 的注释，那种地址从头到尾打不开
  kill(child.pid);
  return { failed: "unreachable" };
}

async function start() {
  const cur = readCur();
  if (cur && cur.url && ["live", "live-external"].includes(await probeDetail(cur.url))) {
    console.log("隧道已在运行，直接复用：" + cur.url);
    return cur;
  }
  // 记着地址却连不上：那个进程多半还在后台无限重试（日志会一直刷 Unauthorized）。
  // 顺手收掉再重建，别留着它空转占端口、刷日志。
  if (cur && cur.pid) {
    kill(cur.pid);
    try { unlinkSync(URL_FILE); } catch {}
  }
  if (!existsSync(BIN)) throw new Error("找不到 cloudflared：" + BIN);
  if (!(await localHealth())) throw new Error(`监督页端口 ${PORT} 没在听，先把面板启动起来`);

  // 让 cloudflared 自己写日志文件，而不是继承我们的管道：
  // 一旦父进程持有 pipe，脚本就没法干净退出，而超时被杀又会把隧道一起带走。
  try {
    if (existsSync(CF_LOG)) renameSync(CF_LOG, CF_LOG.replace(/\.log$/, ".1.log"));
  } catch {}

  const tried = [];
  let nxdomain = false;
  for (const a of ATTEMPTS) {
    const info = await attempt(a.extra);
    if (!info || info.failed) {
      if (info && info.failed === "nxdomain") nxdomain = true;
      tried.push(`${a.label} ✗`);
      continue;
    }
    info.via = a.label;
    writeFileSync(URL_FILE, JSON.stringify(info, null, 2), "utf8");
    try { appendFileSync(LOG_FILE, `[${info.startedAt}] start ${info.url} pid=${info.pid} via=${a.label}\n`, "utf8"); } catch {}
    console.log(`隧道已就绪（${a.label}）：${info.url}`);
    if (info.externalOnly) {
      console.log("注意：这台机器的 DNS 解析不了这个域名（手机热点 / 校园网很常见），所以本机自己打不开它，别人的网络正常可以。");
    }
    return info;
  }

  try { unlinkSync(URL_FILE); } catch {}
  throw new Error(
    nxdomain
      ? `两种连法都试过了，Cloudflare 分的域名根本没发布（DNS 查不到）。这通常是短时间内建太多次临时隧道被限流了，隔几分钟再试就行。已经把它们都停掉了，没留死地址。`
      : `两种连法都没建起来（${tried.join("，")}）。已经把它们都停掉了，免得把死地址发出去。细节看 data/cloudflared.log`
  );
}

function stop() {
  const cur = readCur();
  kill(cur && cur.pid);
  try { unlinkSync(URL_FILE); } catch {}
  console.log("隧道已停止");
}

const cmd = process.argv[2] || "status";
if (cmd === "start") {
  try {
    const r = await start();
    console.log(JSON.stringify(r));
  } catch (e) {
    console.error("失败：" + e.message);
    process.exit(1);
  }
} else if (cmd === "stop") {
  stop();
} else {
  const cur = readCur();
  if (!cur) console.log("没有隧道");
  else {
    const st = await probeDetail(cur.url);
    const live = st === "live" || st === "live-external";
    console.log(
      `${cur.url} | pid=${cur.pid} | 进程在跑=${alive(cur.pid) ? "是" : "否"} | 现在可达=${live ? "是" : "否"}${st === "live-external" ? "（仅外部可达）" : ""}`
    );
    if (!live) console.log("这个地址已经打不开了。重起一个：node tunnel.mjs start（会顺手把旧进程收掉）");
  }
}
