// 守护「plan.mjs 的函数必须走 pure. 前缀」。
//
// 背景：tasks.mjs 用 `import * as pure from "./plan.mjs"`，但 cmdDone 里
// 有一批调用写成了裸的 habitPlan(...)，Node 直接 ReferenceError，
// 用户点「今天做了」时看到的是「失败：出错：habitPlan is not defined」。
// 现有测试都只测纯函数，跑不到 CLI 分支，所以让它漏了。

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const scripts = join(here, "..");
const plan = readFileSync(join(scripts, "plan.mjs"), "utf8");
const tasks = readFileSync(join(scripts, "tasks.mjs"), "utf8");

/** tasks.mjs 自己能解析到的名字：本地定义、import、`const { a, b } = pure` */
function locallyDefined() {
  const names = new Set();
  for (const m of tasks.matchAll(/const\s*\{([^}]+)\}\s*=\s*pure\b/g)) {
    for (const part of m[1].split(",")) {
      const k = part.split(":").pop().trim();
      if (k) names.add(k);
    }
  }
  for (const m of tasks.matchAll(/import\s*\{([^}]+)\}\s*from/g)) {
    for (const part of m[1].split(",")) {
      const k = part.split(" as ").pop().trim();
      if (k) names.add(k);
    }
  }
  for (const m of tasks.matchAll(/(?:function\s+(\w+)|(?:const|let|var)\s+(\w+)\s*=)/g)) {
    names.add(m[1] || m[2]);
  }
  return names;
}

test("plan.mjs 导出的函数在 tasks.mjs 里不会裸调", () => {
  const exported = [...plan.matchAll(/export function (\w+)/g)].map((m) => m[1]);
  assert.ok(exported.length > 10, "plan.mjs 至少该导出一批纯函数");

  const defined = locallyDefined();
  const bare = [];
  for (const name of exported) {
    if (defined.has(name)) continue;
    const hit = tasks.match(new RegExp(`(?<!\\.)\\b${name}\\s*\\(`, "g"));
    if (hit) bare.push(`${name} ×${hit.length}`);
  }
  assert.deepEqual(bare, [], `这些调用缺 pure. 前缀，运行时会 ReferenceError：${bare.join(", ")}`);
});
