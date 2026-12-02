#!/usr/bin/env node
/**
 * 回归测试：用固定「今天」跑一遍样本，检查抽取有没有退化
 *
 * 用法：
 *   node run-cases.mjs               跑全部
 *   node run-cases.mjs --only 04     只跑 id 以 04 开头的
 *
 * 为什么钉住时间：样本里有「下周三」「明天」这类相对时间，
 * 不钉住「今天」，期望值每天都在变，测了也白测。
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspace } from "../workspace.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = findWorkspace();
const CASES_PATH = join(WORKSPACE, "ddl-guard", "cases", "cases.json");
const TMP_DIR = join(WORKSPACE, "ddl-guard", "data", "cases-tmp");
const PARSER = join(HERE, "parse-deepseek.mjs");

const onlyArg = (() => {
  const i = process.argv.indexOf("--only");
  return i !== -1 ? process.argv[i + 1] : null;
})();

function bjDay(ms) {
  const d = new Date(ms + 8 * 3600e3);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function dayOffset(dueIso, nowIso) {
  const due = Date.parse(dueIso);
  const now = Date.parse(String(nowIso).replace(" ", "T") + "+08:00");
  if (!Number.isFinite(due) || !Number.isFinite(now)) return null;
  return Math.round((bjDay(due) - bjDay(now)) / 86400e3);
}

function findTask(tasks, fragment) {
  return tasks.find((t) => `${t.title || ""}${t.action || ""}`.includes(fragment));
}

function check(c, tasks) {
  const problems = [];
  const e = c.expect || {};

  if (typeof e.count === "number") {
    if (tasks.length !== e.count) problems.push(`期望 ${e.count} 条，实际 ${tasks.length} 条`);
  } else {
    if (typeof e.count_min === "number" && tasks.length < e.count_min)
      problems.push(`少于下限 ${e.count_min} 条（实际 ${tasks.length}）`);
    if (typeof e.count_max === "number" && tasks.length > e.count_max)
      problems.push(`多于上限 ${e.count_max} 条（实际 ${tasks.length}）`);
  }

  for (const fragment of e.must_include || []) {
    if (!findTask(tasks, fragment)) problems.push(`没抽到「${fragment}」`);
  }

  for (const [fragment, days] of Object.entries(e.due_days || {})) {
    const task = findTask(tasks, fragment);
    if (!task) {
      problems.push(`「${fragment}」缺失，无法校验时间`);
      continue;
    }
    if (!task.due_at) {
      problems.push(`「${fragment}」没有解析出截止时间`);
      continue;
    }
    const offset = dayOffset(task.due_at, c.now);
    if (offset === null) {
      problems.push(`「${fragment}」的 due_at 无法解析：${task.due_at}`);
    } else if (Math.abs(offset - days) > 1) {
      problems.push(`「${fragment}」应距今天 ${days} 天，实际 ${offset} 天`);
    }
  }

  return problems;
}

function main() {
  if (!existsSync(CASES_PATH)) throw new Error(`找不到样本文件：${CASES_PATH}`);
  mkdirSync(TMP_DIR, { recursive: true });

  let cases = JSON.parse(readFileSync(CASES_PATH, "utf8"));
  if (onlyArg) cases = cases.filter((c) => c.id.startsWith(onlyArg));
  if (!cases.length) throw new Error(`没有匹配 --only ${onlyArg} 的样本`);

  let passed = 0;
  const failures = [];

  for (const c of cases) {
    const txtPath = join(TMP_DIR, `${c.id}.txt`);
    const outPath = join(TMP_DIR, `${c.id}.out.json`);
    writeFileSync(txtPath, c.text, "utf8");

    let tasks;
    try {
      execFileSync(
        process.execPath,
        [PARSER, "--file", txtPath, "--now", c.now, "--out", outPath],
        { stdio: "pipe", encoding: "utf8", timeout: 120000 }
      );
      tasks = JSON.parse(readFileSync(outPath, "utf8"));
    } catch (err) {
      console.log(`[FAIL] ${c.id}  解析调用失败：${String(err.message).slice(0, 160)}`);
      failures.push(c.id);
      continue;
    }

    const problems = check(c, tasks);
    if (problems.length === 0) {
      passed++;
      console.log(`[PASS] ${c.id}  ${tasks.length} 条`);
    } else {
      failures.push(c.id);
      console.log(`[FAIL] ${c.id}  ${tasks.length} 条`);
      for (const p of problems) console.log(`        - ${p}`);
      if (tasks.length) {
        console.log(`        抽到：${tasks.map((t) => t.title).join(" / ")}`);
      }
    }
  }

  console.log(`\n结果：${passed}/${cases.length} 通过`);
  if (failures.length) process.exitCode = 1;
}

try {
  main();
} catch (e) {
  console.error("运行失败：", e.message);
  process.exit(1);
}
