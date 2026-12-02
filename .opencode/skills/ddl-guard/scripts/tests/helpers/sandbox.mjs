/**
 * 测试沙箱 —— 每个测试文件一份独立技能副本，绝不碰真实 data/。
 *
 * 为什么这么隔离：
 *   tasks/clip/remind/panel/alarm/notify 六个脚本都靠「脚本目录上溯四层 = 工作区根」
 *   来找数据目录（`<根>/ddl-guard/data`）。所以把 `.opencode/skills/ddl-guard`
 *   整棵树复制到一个临时目录，再在它的「上四层」建一个空的 `ddl-guard/data`，
 *   脚本自然就只看见沙箱里的数据了 —— 不用给生产代码加任何测试专用分支。
 *
 *   <tmp>/                                   <- 临时的「工作区根」
 *     .opencode/skills/ddl-guard/            <- 复制来的技能本体
 *     ddl-guard/data/                        <- 空的，测试自己往里放
 *
 * 三个环境变量（SUPABASE_URL / SUPABASE_KEY / SUPABASE_SERVICE_ROLE_KEY）在
 * 每次 spawn 前都被抹掉，强制走本地 JSONL，避免测试意外连上真库。
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)); // scripts/tests/helpers
/** 技能本体：.opencode/skills/ddl-guard（含 scripts/ assets/ references/ knowledge/） */
export const SKILL_SRC = resolve(HERE, "..", "..", "..");
/** 真实工作区的数据目录。只用来算哈希，证明测试没碰它。 */
export const REAL_DATA = join(resolve(SKILL_SRC, "..", "..", ".."), "ddl-guard", "data");

/** 这三个一置空，tasks.mjs 的 USE_SUPABASE 就是 false，全程走本地 JSONL */
const SUPABASE_ENV = ["SUPABASE_URL", "SUPABASE_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

const stripBom = (s) => String(s || "").replace(/^\uFEFF/, "");

/**
 * 递归复制目录树。
 * 不用 fs.cpSync：它在 Windows 上对含中文路径的目录树会抛 EIO（Access is denied），
 * 逐文件 copyFileSync 没有这个问题，而且耗时也就几十毫秒。
 */
function copyTree(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const sp = join(src, ent.name);
    const dp = join(dest, ent.name);
    if (ent.isDirectory()) copyTree(sp, dp);
    else copyFileSync(sp, dp);
  }
}

/** 轮询等待某个条件成立（用于等服务进程打印出「就绪」那一行） */
export function waitFor(pred, timeoutMs = 15000, stepMs = 50) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      let v = false;
      try {
        v = pred();
      } catch {
        v = false;
      }
      if (v) return resolve(v);
      if (Date.now() - t0 > timeoutMs) {
        return reject(new Error(`waitFor 超时（${timeoutMs}ms）`));
      }
      setTimeout(tick, stepMs);
    };
    tick();
  });
}

/** 稳定哈希：按路径排序，把「相对路径 + 文件内容」依次喂进 sha256 */
export function hashDir(dir) {
  const h = createHash("sha256");
  if (!existsSync(dir)) return "MISSING";
  const walk = (d, prefix) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const rel = prefix ? `${prefix}/${name}` : name;
      if (statSync(p).isDirectory()) walk(p, rel);
      else {
        h.update(rel);
        h.update("\0");
        h.update(readFileSync(p));
        h.update("\0");
      }
    }
  };
  walk(dir, "");
  return h.digest("hex");
}

export function makeSandbox() {
  const root = mkdtempSync(join(tmpdir(), "ddlg-test-"));
  const skill = join(root, ".opencode", "skills", "ddl-guard");
  const data = join(root, "ddl-guard", "data");
  copyTree(SKILL_SRC, skill);
  mkdirSync(data, { recursive: true });

  const baseEnv = { ...process.env };
  for (const k of SUPABASE_ENV) delete baseEnv[k];

  const scriptPath = (script) => join(skill, "scripts", script);
  const dataPath = (name) => join(data, name);

  /**
   * 跑一个脚本（沙箱里的副本），同步等它结束。
   * 默认 cwd = 沙箱根 —— 因为 clip.mjs 的 --out 是按 cwd 解析的。
   */
  const run = (script, args = [], opts = {}) => {
    const r = spawnSync(process.execPath, [scriptPath(script), ...args], {
      cwd: opts.cwd || root,
      env: { ...baseEnv, ...(opts.env || {}) },
      timeout: opts.timeout ?? 10000,
      encoding: "utf8",
      windowsHide: true,
    });
    return {
      code: r.status,
      signal: r.signal,
      stdout: stripBom(r.stdout || ""),
      stderr: stripBom(r.stderr || ""),
      error: r.error ? String(r.error.message) : null,
    };
  };

  /**
   * 起一个常驻服务进程（remind / panel），不等它结束 —— 由调用方负责 kill。
   * stdout/stderr 是累积的，配合 waitFor 轮询「就绪」信号。
   */
  const spawnBg = (script, args = [], opts = {}) => {
    const child = spawn(process.execPath, [scriptPath(script), ...args], {
      cwd: opts.cwd || root,
      env: { ...baseEnv, ...(opts.env || {}) },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    return {
      child,
      get stdout() {
        return stripBom(stdout);
      },
      get stderr() {
        return stripBom(stderr);
      },
      kill: () => {
        try {
          child.kill();
        } catch {
          /* 已经退了 */
        }
      },
    };
  };

  /** 解析 stdout 成 JSON，失败时把原始输出带进错误里，方便定位 */
  const json = (result) => {
    try {
      return JSON.parse(result.stdout);
    } catch (e) {
      throw new Error(
        `stdout 不是合法 JSON：${e.message}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
      );
    }
  };

  const writeJson = (name, obj) => {
    writeFileSync(dataPath(name), typeof obj === "string" ? obj : JSON.stringify(obj, null, 2), "utf8");
  };
  const writeRaw = (name, text) => writeFileSync(dataPath(name), text, "utf8");
  /** 写 tasks.jsonl（传数组或原始文本） */
  const writeTasks = (rows) => {
    const text = typeof rows === "string" ? rows : rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    writeFileSync(dataPath("tasks.jsonl"), text, "utf8");
  };
  /** 写 queue.jsonl */
  const writeQueue = (rows) => writeTasksTo("queue.jsonl", rows);
  function writeTasksTo(name, rows) {
    const text = typeof rows === "string" ? rows : rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    writeFileSync(dataPath(name), text, "utf8");
  }
  /** batch.json 写在沙箱根，配合 tasks.mjs save --file <路径> */
  const writeBatch = (rows, name = "batch.json") => {
    const p = join(root, name);
    writeFileSync(p, JSON.stringify(rows, null, 2), "utf8");
    return p;
  };

  const readText = (name) => (existsSync(dataPath(name)) ? stripBom(readFileSync(dataPath(name), "utf8")) : null);
  const readJson = (name) => {
    const t = readText(name);
    return t === null ? null : JSON.parse(t);
  };
  /** 读 tasks.jsonl 成数组（跳过坏行，与生产代码同款宽容） */
  const readTasks = () =>
    (readText("tasks.jsonl") || "")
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

  const listFiles = (sub = "") =>
    existsSync(join(data, sub)) ? readdirSync(join(data, sub)).sort() : [];
  const exists = (name) => existsSync(dataPath(name));
  const hashData = () => hashDir(data);
  const destroy = () => rmSync(root, { recursive: true, force: true });

  return {
    root,
    skill,
    data,
    run,
    spawnBg,
    json,
    writeJson,
    writeRaw,
    writeTasks,
    writeQueue,
    writeBatch,
    readText,
    readJson,
    readTasks,
    listFiles,
    exists,
    hashData,
    destroy,
    scriptPath,
    dataPath,
  };
}
