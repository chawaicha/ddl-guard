/**
 * 全站时间输入：一句话 → 时间戳。后端只有这一份。
 * 规则见《后端判断设计》第十节：闭集词表，不做通用语言理解；
 * 认不出来就明说没听懂，绝不猜一个时间。
 *
 * 用法：
 *   parseWhen("周五晚上七点半", { mode: "due" })
 *   parseWhen("提前两小时",     { mode: "remind", anchorMs: Date.parse(due_at) })
 *   await parseWhenSmart(raw,   { mode: "due", ai: true })  // 本地认不出时才问模型
 */

import { chat } from "./llm.mjs";

const pad2 = (n) => String(n).padStart(2, "0");
const DAY = 864e5;

export const WHEN_HELP = "试试「明晚八点」「周五 17:30」「三天后」";
export const WHEN_HELP_REMIND = WHEN_HELP + "「提前两小时」";

const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

function cnNum(raw) {
  const s = String(raw || "").replace(/\s+/g, "");
  if (!s) return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === "半") return 0.5;
  if (s === "十") return 10;
  // 十一 / 十二 / 十九 —— 「十X」不是「一十X」
  let m = /^十([一二三四五六七八九])$/.exec(s);
  if (m) return 10 + CN[m[1]];
  // 二十 / 二十三 / 九十九
  m = /^([一二两三四五六七八九])十([一二三四五六七八九])?$/.exec(s);
  if (m) return CN[m[1]] * 10 + (m[2] ? CN[m[2]] : 0);
  // 零五 / 〇七 —— 口语里「七点零五」
  m = /^[零〇]([一二三四五六七八九])$/.exec(s);
  if (m) return CN[m[1]];
  m = /^([一二两三四五六七八九])$/.exec(s);
  if (m) return CN[m[1]];
  return NaN;
}

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 给人看的落点：今天 20:00 · 还剩 2 小时 */
export function whenText(ms, nowMs = Date.now()) {
  const d = new Date(ms), n = new Date(nowMs);
  const hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  let day;
  if (sameDay(d, n)) day = "今天";
  else if (sameDay(new Date(ms - DAY), n)) day = "明天";
  else if (sameDay(new Date(ms - 2 * DAY), n)) day = "后天";
  else day = `${d.getMonth() + 1}/${pad2(d.getDate())}`;
  const diff = ms - nowMs;
  if (diff <= 0) return `${day} ${hm} · 已经过去了`;
  if (diff < 36e5) return `${day} ${hm} · 还剩 ${Math.max(1, Math.round(diff / 60e3))} 分钟`;
  if (diff < DAY) return `${day} ${hm} · 还剩 ${(diff / 36e5).toFixed(diff < 2 * 36e5 ? 1 : 0)} 小时`;
  return `${day} ${hm} · 还剩 ${Math.round(diff / DAY)} 天`;
}

function ok(ms, extra = {}) {
  return { ok: true, kind: "abs", ms, at: new Date(ms).toISOString(), ...extra };
}
function no(reason, extra = {}) {
  return { ok: false, reason, ...extra };
}

/**
 * 本地闭集解析。认不出返回 ok:false，不抛错。
 * mode: due（截止，默认当天 23:59）| remind（提醒节点，可写「提前两小时」）| clock（只要钟点）
 */
export function parseWhen(raw, opt = {}) {
  const mode = opt.mode === "remind" || opt.mode === "clock" ? opt.mode : "due";
  const nowMs = Number(opt.nowMs) || Date.now();
  const help = mode === "remind" ? WHEN_HELP_REMIND : WHEN_HELP;
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return no("empty", { message: "还没写时间", help });

  /* 1. 机器格式先走：2026-11-25T22:00 / 2026-11-25 22:00 */
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) {
    const norm = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)
      ? s + ":00+08:00"
      : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)
        ? s.replace(" ", "T") + ":00+08:00"
        : s;
    const ms = Date.parse(norm);
    if (!Number.isFinite(ms)) return no("bad", { message: "这个时间不合法", help });
    return ok(ms, { text: whenText(ms, nowMs), past: ms <= nowMs, phrase: s });
  }

  /* 2. 相对量：「提前两小时 / 半小时前」锚的是截止，只对提醒节点开放；
        「两小时后」锚的是现在，截止和提醒都能用（「三天后」留给日期档，落成那天 23:59） */
  const neg = /(?:提前|早)\s*([0-9一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头|天)/.exec(s)
    || /([0-9一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头|天)\s*(?:以前|之前|前)/.exec(s);
  const pos = /([0-9一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头)\s*(?:以后|之后|后)/.exec(s);
  if (neg || pos) {
    const m2 = neg || pos;
    const v = cnNum(m2[1]);
    if (!Number.isFinite(v)) return no("bad", { message: "没看懂这个时长", help });
    const mins = m2[2] === "天" ? v * 1440 : m2[2] === "分钟" || m2[2] === "分" ? v : v * 60;
    if (!neg) {
      const ms0 = nowMs + mins * 60e3;
      return ok(ms0, { text: whenText(ms0, nowMs), phrase: s });
    }
    if (mode !== "remind") {
      return no("relative", { message: "「提前多久」只能用在提醒节点上", help });
    }
    const anchor = Number(opt.anchorMs) || 0;
    if (!anchor) return no("anchor", { message: "这条还没有截止时间，没法算「提前多久」", help });
    const ms = anchor - mins * 60e3;
    if (ms <= nowMs) return no("past", { ms, text: whenText(ms, nowMs), message: "提前这么多，落点已经过去了", help });
    return ok(ms, { kind: "off", offMin: -mins, anchorMs: anchor, text: whenText(ms, nowMs), phrase: s });
  }

  let m;
  const base = new Date(nowMs);
  const y = base.getFullYear(), mo = base.getMonth(), dd = base.getDate();
  const mk = (yy, mm, d2, h, mi) => new Date(yy, mm, d2, h, mi, 0, 0).getTime();
  let day = null;          // 年月日基准
  let weekday = false;     // 周词：过了就顺延一周
  let explicitDate = false;// 写了具体日期：过了不许自动顺延，交给调用方拦
  let periodEnd = false;   // 「这周内」= 本周日 23:59

  /* 3. 日期 */
  if (/这周内|本周内|这周之前|本周之前/.test(s)) {
    const mon = new Date(y, mo, dd - ((base.getDay() + 6) % 7));
    day = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    periodEnd = true;
    explicitDate = true;
  } else if ((m = /(这|本|下下|下)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/.exec(s))) {
    const tg = WD[m[2]];
    const weeks = m[1] === "下下" ? 2 : m[1] === "下" ? 1 : 0;
    const mon = new Date(y, mo, dd - ((base.getDay() + 6) % 7));
    day = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + (tg === 0 ? 6 : tg - 1) + weeks * 7);
    weekday = true;
  } else if (/大后天/.test(s)) {
    day = new Date(y, mo, dd + 3);
    explicitDate = true;
  } else if (/后天/.test(s)) {
    day = new Date(y, mo, dd + 2);
    explicitDate = true;
  } else if (/(明天|明日|明晚|明早|明儿)/.test(s)) {
    day = new Date(y, mo, dd + 1);
    explicitDate = true;
  } else if (/(今天|今日|今晚|今早|今儿)/.test(s)) {
    // 0–4 点说「今晚」指刚过去的那个晚上，不是 19 小时之后
    const h0 = base.getHours();
    if (h0 < 4 && /今晚|夜里|晚上/.test(s)) day = new Date(y, mo, dd - 1);
    else day = new Date(y, mo, dd);
    explicitDate = true;
  } else if ((m = /([0-9一二两三四五六七八九十]+)\s*天\s*(?:以后|之后|后)/.exec(s))) {
    const v = cnNum(m[1]);
    if (Number.isFinite(v)) {
      day = new Date(y, mo, dd + v);
      explicitDate = true;
    }
  } else if ((m = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(s))) {
    day = new Date(y, +m[1] - 1, +m[2]);
    explicitDate = true;
  } else if ((m = /(?:^|[^\d])(\d{1,2})\s*[日号]/.exec(s))) {
    day = new Date(y, mo, +m[1]);
    explicitDate = true;
  }

  /* 4. 时刻 */
  let h = null, mi = 0;
  if ((m = /(\d{1,2})\s*[:：]\s*(\d{1,2})/.exec(s))) {
    h = +m[1]; mi = +m[2];
  } else if ((m = /(\d{1,2})\s*[点时時]\s*(半|\d{1,2}|[零〇一二两三四五六七八九十]+)?\s*分?/.exec(s))) {
    h = +m[1]; mi = !m[2] ? 0 : m[2] === "半" ? 30 : cnNum(m[2]);
  } else if ((m = /([一二两三四五六七八九十]+)\s*[点时時]\s*(半|[零〇一二三四五六七八九十]+)?\s*分?/.exec(s))) {
    h = cnNum(m[1]); mi = !m[2] ? 0 : m[2] === "半" ? 30 : cnNum(m[2]);
  }
  if (h != null) {
    if (h < 12) {
      if (/下午|午后|傍晚/.test(s)) h += 12;
      else if (/晚上|夜里|晚/.test(s)) h += 12;
      else if (/凌晨/.test(s)) h = h === 12 ? 0 : h;
    } else if (h === 12 && /凌晨/.test(s)) {
      h = 0;
    }
    if (!Number.isFinite(h) || h > 23 || !Number.isFinite(mi) || mi > 59) h = null;
  }

  /* 5. 没写钟点：按时间段给默认值（截止默认当天结束前） */
  if (h == null) {
    if (!day) return no("no-time", { message: "没听懂这个时间", help });
    if (/凌晨/.test(s)) { h = 0; mi = 0; }
    else if (/早上|上午/.test(s)) { h = 8; mi = 0; }
    else if (/中午/.test(s)) { h = 12; mi = 0; }
    else if (/下午/.test(s)) { h = 14; mi = 0; }
    else if (/傍晚/.test(s)) { h = 18; mi = 0; }
    else if (/晚上|夜里|晚/.test(s)) { h = mode === "due" ? 23 : 20; mi = mode === "due" ? 59 : 0; }
    else { h = mode === "due" ? 23 : 9; mi = mode === "due" ? 59 : 0; }
  }
  if (periodEnd) { h = 23; mi = 59; }

  /* 6. 落点 */
  let ms, shifted = false;
  if (day) {
    ms = mk(day.getFullYear(), day.getMonth(), day.getDate(), h, mi);
    if (weekday && ms < nowMs) {
      ms += 7 * DAY;
      shifted = true;
    }
  } else {
    ms = mk(y, mo, dd, h, mi);
    if (ms < nowMs) {
      // 学生的「六点」几乎都是十八点：没写上下午且已经过了，先按下午再算一次
      if (h < 12 && !/上午|早上|凌晨/.test(s)) {
        const t2 = mk(y, mo, dd, h + 12, mi);
        if (t2 >= nowMs) { ms = t2; shifted = true; }
      }
      if (ms < nowMs) {
        ms = mk(y, mo, dd + 1, h, mi);
        shifted = true;
      }
    }
  }
  if (!Number.isFinite(ms)) return no("bad", { message: "没听懂这个时间", help });

  const past = ms <= nowMs;
  return ok(ms, {
    text: whenText(ms, nowMs),
    past,
    shifted,
    softPast: past && explicitDate, // 写了具体日子却已经过去：不许自动顺延
    phrase: s,
  });
}

/** 本地认不出时才问模型；模型给的也得能被本机校验。 */
export async function parseWhenSmart(raw, opt = {}) {
  const r = parseWhen(raw, opt);
  if (r.ok || opt.ai === false || r.reason === "anchor") return r;
  const nowMs = Number(opt.nowMs) || Date.now();
  const mode = opt.mode === "remind" ? "remind" : "due";
  try {
    const out = await chat(
      [
        {
          role: "system",
          content:
            "把用户说的中文时间翻译成一个绝对时刻。只输出 JSON：{\"at\":\"YYYY-MM-DDTHH:mm:00+08:00\"}。" +
            "今天按 " + new Date(nowMs).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) + " 算（北京时间）。" +
            "认不出就输出 {\"at\":null}，不要瞎猜。" +
            (mode === "remind" ? "如果是「提前X」，输出 {\"offsetMinutes\":数字}。" : ""),
        },
        { role: "user", content: String(raw) },
      ],
      { json: true, maxTokens: 300, temperature: 0, timeoutMs: Number(opt.timeoutMs) || 8000 }
    );
    const j = JSON.parse(out.content);
    if (Number.isFinite(j?.offsetMinutes) && mode === "remind") {
      const anchor = Number(opt.anchorMs) || 0;
      if (!anchor) return no("anchor", { message: "这条还没有截止时间，没法算「提前多久」", help: WHEN_HELP_REMIND });
      const ms = anchor - Number(j.offsetMinutes) * 60e3;
      if (ms <= nowMs) return no("past", { ms, text: whenText(ms, nowMs), message: "提前这么多，落点已经过去了", help: WHEN_HELP_REMIND });
      return ok(ms, { kind: "off", offMin: -Number(j.offsetMinutes), anchorMs: anchor, text: whenText(ms, nowMs), byModel: true });
    }
    const ms = Date.parse(String(j?.at || ""));
    if (!Number.isFinite(ms)) return r;
    if (ms <= nowMs - 30 * DAY || ms > nowMs + 3 * 365 * DAY) return r; // 明显离谱的不收
    return ok(ms, { text: whenText(ms, nowMs), past: ms <= nowMs, byModel: true });
  } catch {
    return r;
  }
}

/* ---------------- 自检 ---------------- */
if (process.argv[1] && process.argv[1].endsWith("when.mjs")) {
  const cases = process.argv.slice(2);
  const list = cases.length
    ? cases
    : ["周五晚上七点半", "明晚八点", "明天下午", "三天后", "11月25日 17:30", "25号", "这周内", "今晚", "6点", "17:30", "过几天"];
  for (const c of list) {
    const r = parseWhen(c, { mode: "due", nowMs: Date.now() });
    console.log(c.padEnd(14), r.ok ? r.text : "没听懂(" + r.reason + ")");
  }
  const r2 = parseWhen("提前两小时", { mode: "remind", anchorMs: Date.now() + 5 * 36e5 });
  console.log("提前两小时".padEnd(12), r2.ok ? r2.text : "没听懂(" + r2.reason + ")");
}
