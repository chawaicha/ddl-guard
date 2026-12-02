#!/usr/bin/env node
/**
 * 演示数据：给刚 clone 下来的仓库塞 4 条任务，让面板不是空的。
 *
 * 用法（在仓库根目录）：
 *   node tools/seed-demo.mjs
 *
 * 设计：
 *   - 第一条 10 分钟后截止。按追杀规则，来不及提前 60 分钟，会被压到「现在 + 3 分钟」，
 *     所以打开面板后 3 分钟左右就能看到全屏追杀页，不用等。
 *   - 第二条 3 小时后截止，用来演示温和提醒（刚建完 1 分钟后会先弹一次）。
 *   - 第三条没有截止时间，用来演示「无期任务」。
 *   - 第四条 4 天后截止，用来演示自动提醒排期（3 天前/1 天前的 16:30 等节点真的排上）。
 *   - 没有 .env 时写本地 ddl-guard/data/tasks.jsonl；有 .env 时写 Supabase。
 *   - 同标题重复执行会被去重（source_hash 相同），不会越跑越多。
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const TASKS = join(ROOT, "app", "scripts", "tasks.mjs");

const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const local = (ms) =>
  new Date(ms).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

const batch = {
  tasks: [
    {
      title: "演示：提交实验报告",
      action: "手写，交到实验楼 B302。这条 10 分钟后截止，用来演示追杀。",
      due_text: "10 分钟后",
      due_at: iso(now + 10 * 60e3),
      confidence: 1,
      shape: "small",
    },
    {
      title: "演示：复习线代第三章",
      action: "过一遍例题和课后题。这条 3 小时后截止，用来演示温和提醒。",
      due_text: "3 小时后",
      due_at: iso(now + 3 * 3600e3),
      confidence: 1,
      shape: "big",
    },
    {
      title: "演示：找导师聊选题",
      action: "还没约时间。这条没有截止时间，用来演示「无期任务」。",
      due_text: "",
      due_at: null,
      confidence: 1,
      shape: "small",
    },
    {
      title: "演示：下周交课程论文",
      action: "4 天后截止。这条用来演示自动提醒排期：3 天前/1 天前的 16:30、6 小时/3 小时前。",
      due_text: "4 天后",
      due_at: iso(now + 4 * 864e5),
      confidence: 1,
      shape: "big",
    },
  ],
};

const dir = mkdtempSync(join(tmpdir(), "ddlg-demo-"));
const file = join(dir, "batch.json");
writeFileSync(file, JSON.stringify(batch, null, 2), "utf8");

const r = spawnSync(process.execPath, [TASKS, "save", "--file", file], {
  cwd: ROOT,
  stdio: "inherit",
  windowsHide: true,
});

rmSync(dir, { recursive: true, force: true });

if (r.status !== 0) {
  console.error("演示数据写入失败。先把上面的报错发出来，再看 README 的「快速开始」。");
  process.exit(r.status || 1);
}

console.log("");
console.log("演示数据已写入。接下来：");
console.log("  1. 另开一个窗口：node app/scripts/panel.mjs");
console.log(`  2. 大约 3 分钟后（${local(now + 3 * 60e3)} 左右）会弹出全屏追杀页`);
console.log("  3. 追杀页只有「现在就去做」；点它、算对一道三位数，窗口才会关");
console.log("");
console.log("注意：追杀是 Windows 专属（Edge kiosk）。没有 .env 时写在本地 data/tasks.jsonl。");
