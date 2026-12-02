// 把 Supabase 地址和 anon key 写进 public/config.js。
// anon key 是设计上就要暴露给浏览器的（它只代表「匿名访客」这个身份，
// 真正的权限由数据库的 RLS 和函数授权决定），所以放前端没问题；
// service_role key 绝对不能出现在这里。
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV = resolve(HERE, "../ddl-guard/.env");
const OUT = join(HERE, "public/config.js");

if (!existsSync(ENV)) {
  console.error("找不到 ddl-guard/.env");
  process.exit(1);
}

const env = {};
for (const line of readFileSync(ENV, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const url = env.SUPABASE_URL || "";
const key = env.SUPABASE_ANON_KEY || "";

if (!url) {
  console.error("ddl-guard/.env 里没有 SUPABASE_URL");
  process.exit(1);
}
if (!key) {
  console.error(
    "ddl-guard/.env 里没有 SUPABASE_ANON_KEY。\n" +
      "去 Supabase Dashboard → Project Settings → API Keys，复制 anon / public key，\n" +
      "在 ddl-guard/.env 里加一行：SUPABASE_ANON_KEY=..."
  );
  process.exit(1);
}

// 兜底：如果误把 service_role 写进来，直接拦下来
if (/service_role/.test(Buffer.from(key.split(".")[1] || "", "base64").toString("utf8"))) {
  console.error("这个 key 是 service_role，绝对不能放前端。要用 anon key。");
  process.exit(1);
}

writeFileSync(
  OUT,
  "// 构建产物，不要手改\nwindow.__CFG__ = " +
    JSON.stringify({ url, key }, null, 2) +
    ";\n",
  "utf8"
);
console.log("已生成 " + OUT);
