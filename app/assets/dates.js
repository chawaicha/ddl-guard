/**
 * 把一句话里的相对日期（「下周四」「明天」「11/16」）换算成「以今天为参照」的说法。
 *
 * 两趟走：
 *   1. 按 baseMs（任务被复制/创建那一刻）把相对词还原成绝对日期；
 *   2. 再按 nowMs（今天）重新表达 —— 明天 / 后天 / 本周五 / 下周三 / 11月25日。
 *
 * 基准必须是 baseMs，因为「下周四」是原文作者当时说的话：11-15（周日）写的
 * 「下周四」是 11-19，不是当前这一周的周四。
 *
 * 纯函数，浏览器用 <script src> 挂到 window.DDLDates，Node 里 require 直接用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DDLDates = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DAY = 864e5;
  const WEEK = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, 七: 7,
    1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7,
  };
  const WEEK_NAME = ["", "一", "二", "三", "四", "五", "六", "日"];

  /** 北京时区的年月日（不依赖运行机器时区） */
  function bjYmd(ms) {
    const d = new Date((Number(ms) || 0) + 8 * 3600e3);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  /** 把年月日折成「第几天」，跨月跨年的加减都变成整数运算 */
  function dayNum(o) {
    return Math.round(Date.UTC(o.y, o.m - 1, o.d) / DAY);
  }
  function ymdFromDay(n) {
    const d = new Date(n * DAY);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  /** 1=周一 … 7=周日 */
  function wd(n) {
    return ((((n + 3) % 7) + 7) % 7) + 1;
  }

  function dateLabel(t, today) {
    return t.y === today.y ? t.m + "月" + t.d + "日" : t.y + "年" + t.m + "月" + t.d + "日";
  }

  /** 绝对日期 → 以今天为参照的说法 */
  function relLabel(t, today) {
    const tn = dayNum(t);
    const nn = dayNum(today);
    const d = tn - nn;
    if (d === 0) return "今天";
    if (d === 1) return "明天";
    if (d === 2) return "后天";
    if (d === -1) return "昨天";
    if (d === -2) return "前天";
    const tw = wd(tn);
    const nw = wd(nn);
    const diffWeeks = Math.round((tn - tw - (nn - nw)) / 7);
    if (diffWeeks === 0) return "本周" + WEEK_NAME[tw];
    if (diffWeeks === 1) return "下周" + WEEK_NAME[tw];
    if (diffWeeks === -1) return "上周" + WEEK_NAME[tw];
    return dateLabel(t, today);
  }

  const REL = {
    大后天: 3, 后天: 2, 明天: 1, 明日: 1, 明儿: 1,
    今天: 0, 今日: 0,
    昨天: -1, 昨日: -1, 前天: -2, 大前天: -3,
  };

  const RE_WEEK = /(下下|下|本|这|上)\s*(?:周|星期|礼拜)\s*([一二三四五六日天七1-7])/g;
  const RE_REL = /(大后天|大前天|后天|前天|明早|明晚|明天|明日|明儿|今天|今日|昨天|昨日)/g;
  const RE_BARE = /(?:周|星期|礼拜)\s*([一二三四五六日天七1-7])/g;
  const RE_YMD = /(\d{4})\s*[年\-\/]\s*(\d{1,2})\s*[月\-\/]\s*(\d{1,2})\s*[日号]?/g;
  const RE_MD = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
  const RE_SLASH = /(\d{1,2})\s*[\/\-]\s*(\d{1,2})/g;

  function okDate(mo, d) {
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
  }

  /**
   * @param {string} text  原话
   * @param {number} baseMs 这句话的语境基准（任务创建/复制时刻）
   * @param {number} nowMs  今天
   * @returns {string}
   */
  function humanize(text, baseMs, nowMs) {
    if (!text) return "";
    const s = String(text);
    const now = Number(nowMs) || Date.now();
    const baseMsN = Number(baseMs) || now;
    const base = bjYmd(baseMsN);
    const today = bjYmd(now);
    const baseN = dayNum(base);
    const weekStart = baseN - (wd(baseN) - 1);

    const taken = [];
    const edits = [];

    function overlaps(start, end) {
      return taken.some((r) => start < r.end && end > r.start);
    }

    function run(re, handler) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s))) {
        const start = m.index;
        const end = start + m[0].length;
        if (overlaps(start, end)) continue;
        let out = null;
        try {
          out = handler(m, start);
        } catch {
          out = null;
        }
        // 命中了但不换算（例如「每周二」）也要占位，
        // 免得被后面更短的规则切一半改掉。
        taken.push({ start, end });
        if (out != null) edits.push({ start, end, out });
      }
    }

    // 1) 带前缀的星期：下周四 / 本周五 / 这周日 / 下礼拜二 / 上周三
    run(RE_WEEK, (m) => {
      const off = { 下下: 2, 下: 1, 本: 0, 这: 0, 上: -1 }[m[1]];
      const n = WEEK[m[2]];
      if (off == null || !n) return null;
      return relLabel(ymdFromDay(weekStart + off * 7 + (n - 1)), today);
    });

    // 2) 相对日：明天 / 后天 / 大后天 / 昨天 / 明晚 …
    run(RE_REL, (m) => {
      const w = m[1];
      if (w === "明早") return relLabel(ymdFromDay(baseN + 1), today) + "早上";
      if (w === "明晚") return relLabel(ymdFromDay(baseN + 1), today) + "晚上";
      const k = REL[w];
      if (k == null) return null;
      return relLabel(ymdFromDay(baseN + k), today);
    });

    // 3) 裸星期：周三 / 星期四 / 礼拜天 —— 理解为「离基准日最近的那个」
    run(RE_BARE, (m, start) => {
      if (s[start - 1] === "每") return null; // 每周二 / 每周三：周期，不换算
      const n = WEEK[m[1]];
      if (!n) return null;
      let target = weekStart + (n - 1);
      if (target < baseN) target += 7;
      return relLabel(ymdFromDay(target), today);
    });

    // 4) 完整日期：2026年11月17日 / 2026-11-17
    run(RE_YMD, (m) => {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (!okDate(mo, d)) return null;
      return relLabel({ y, m: mo, d }, today);
    });

    // 5) 月日：11月17日 / 11月17号
    run(RE_MD, (m) => {
      const mo = Number(m[1]);
      const d = Number(m[2]);
      if (!okDate(mo, d)) return null;
      let y = base.y;
      if (mo < base.m - 6) y += 1; // 12 月里写「1月5日」= 次年
      return relLabel({ y, m: mo, d }, today);
    });

    // 6) 斜杠/短横：11/16、11-16（排在完整日期后面，避免把 2026-11-17 切一半）
    run(RE_SLASH, (m) => {
      const mo = Number(m[1]);
      const d = Number(m[2]);
      if (!okDate(mo, d)) return null;
      let y = base.y;
      if (mo < base.m - 6) y += 1;
      return relLabel({ y, m: mo, d }, today);
    });

    if (!edits.length) return s;
    // 「下周四晚」→「明天」+「晚」读着别扭，补成「明天晚上」。
    // 只补「天/日」结尾 + 后面紧跟单个「晚/早」的情况；
    // 「明天上午」这种原本就有的不会被重复补，因为匹配到的是「明天」后面跟的是「上」。
    for (const e of edits) {
      const after2 = s.slice(e.end, e.end + 2);
      if (after2 === "晚上" || after2 === "早上") continue; // 原文已经是完整词
      if (/天$/.test(e.out) && (s[e.end] === "晚" || s[e.end] === "早")) {
        // 「下周四晚」→ 把那个「晚」一起吃掉，换成「晚上」
        e.out += s[e.end] + "上";
        e.end += 1;
      }
    }
    edits.sort((a, b) => b.start - a.start);
    let out = s;
    for (const e of edits) out = out.slice(0, e.start) + e.out + out.slice(e.end);
    return out;
  }

  /**
   * 正文里和截止时刻重复的说法（「下午 14:00」）直接删掉。
   *
   * 卡片右侧已经写了 11/25 14:00 + 还剩 4 天，正文里再出现一个裸时刻，
   * 放几天之后会被读成「今天下午」，反而误导。所以：
   *   - 没有日期前缀（今天/明天/下周X…）的裸时刻，且时分与截止时间完全一致 → 删
   *   - 带日期前缀的不动：那是另一段信息（可能是集合时间而非截止时间）
   *   - 删完变空 → 原样返回，宁可啰嗦也别把正文清空
   */
  const RE_ECHO = /(今天|明天|后天|大后天|昨天|前天|本周[一二三四五六日天]|这周[一二三四五六日天]|下周[一二三四五六日天]|上周[一二三四五六日天])?\s*(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里)?\s*(\d{1,2})\s*[:：点时]\s*(\d{1,2})?\s*分?(?:\s*(?:之前|以前|前))?/g;

  function dropDueEcho(text, dueMs) {
    if (!text || !dueMs) return text || "";
    const src = String(text);
    const due = new Date(Number(dueMs) + 8 * 3600e3);
    const dh = due.getUTCHours();
    const dm = due.getUTCMinutes();

    let cut = false;
    const out = src.replace(RE_ECHO, (m, pre, part, h, mi) => {
      if (pre) return m; // 「下周三 14:00」这种带日期的，不碰
      let hh = Number(h);
      if (/下午|傍晚|晚上|夜里/.test(part || "") && hh < 12) hh += 12;
      if (part === "中午" && hh < 11) hh += 12;
      const mm = mi == null || mi === "" ? 0 : Number(mi);
      if (hh !== dh || mm !== dm) return m;
      cut = true;
      return "";
    });
    if (!cut) return src;

    const tidy = out
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([，。；、,!?！？])/g, "$1")
      .replace(/^[\s，,、；;：:]+/, "")
      .trim();
    return tidy || src;
  }

  return { humanize, dropDueEcho, relLabel, bjYmd, dayNum, ymdFromDay };
});
