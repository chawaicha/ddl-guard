/**
 * 找仓库根目录。
 *
 * 以前脚本靠固定的四层目录定位工作区；代码搬到 `app/` 后层数变了，以后还可能再搬。
 * 所以改成「向上找同时有 app/ 和 ddl-guard/ 的那一层」：
 *
 *   <仓库根>/
 *     app/          ← 本文件在这里
 *     ddl-guard/    ← 运行数据、schema、.env
 *
 * 测试沙箱也照这个形状造：<tmp>/app + <tmp>/ddl-guard。
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export function findWorkspace(start = HERE) {
  let d = start;
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(d, "app")) && existsSync(join(d, "ddl-guard"))) return d;
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  // 兜底：app 的上一层（正常仓库布局下就是根）
  return resolve(HERE, "..");
}
