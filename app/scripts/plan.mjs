/**
 * 提醒时刻的纯计算。
 *
 * 给「现在几点 + 截止时间 + 策略」，算出该在哪些时刻提醒；以及这条任务
 * 现在处在什么状态（静默 / 承诺 / 被监督 / 关了自动档）。
 *
 * 这个文件里**只有计算**：不读写数据库、不碰文件、不解析命令行、不打印。
 * 策略（提醒几点、提前多久、宽限多久、勿扰放行哪两档）全部通过 ctx 参数注入，
 * 所以任何场景都能在测试里造出来，不用真去建一条逾期 12 天的任务。
 *
 * 副作用留在 tasks.mjs（存库、写文件、CLI）。分界线就是这一句：
 * 「给定输入算出结果」在这边，「结果落到哪里」在那边。
 */

export const TZ_OFFSET_MS = 8 * 3600e3; // Asia/Shanghai

/* ---------------- 哨兵节点 ----------------
 *
 * 任务的「状态」没有数据库列，全靠 remind_plan 里一个特殊节点表示。
 * 这么设计是为了零 schema 变更：老库新库都能直接跑。
 */
export const MUTED_KIND = "muted";
export const MUTED_AT = "9999-12-31T00:00:00.000Z";
export const SHAPE_KIND = "shape"; // 大任务 / 小动作
export const SHAPE_AT = "0001-01-01T00:00:00.000Z";
export const SUPERVISE_KIND = "supervise"; // 拉人监督
export const SUPERVISE_AT = "0001-01-01T00:00:00.000Z";
export const PROMISE_KIND = "promise"; // 点过「现在就去做」
export const FINAL_KIND = "final"; // 承诺之后唯一还剩的那次提醒
export const SHAPES = ["big", "small"];

/* ---------------- 默认策略 ----------------
 *
 * 真实值来自 references/reminder-nodes.json（应用自带）和
 * data/settings.json 的 remindOffsets（用户自己改的）。tasks.mjs 读好之后
 * 拼成 ctx 传进来；测的时候自己造一个 ctx 就行，不用改文件。
 */
export const DEFAULT_PLAN_CTX = Object.freeze({
  nodes: [
    { days: 7, kind: "7d", label: "一周前" },
    { days: 3, kind: "3d", label: "三天前" },
    { days: 1, kind: "1d", label: "一天前" },
  ],
  remindHour: 16,
  remindMinute: 30,
  graceHours: 6,
  graceDelayMs: 5 * 60e3,
  nearNodes: [
    { minutes: 60, kind: "1h", label: "1 小时后截止" },
    { minutes: 30, kind: "30m", label: "半小时后截止" },
  ],
  lockBeforeMinutes: 30,
  maxPastHours: 12,
  snoozeMinutes: 15,
  maxSnooze: 2,
  finalBeforeMinutes: 60,
  finalRepeatMinutes: 10,
  dndPingMinutes: [40, 5], // 勿扰期间唯一放行的两档
});

/** 把外部策略和默认值合起来，缺什么补什么 */
export function planCtx(partial = {}) {
  const ctx = { ...DEFAULT_PLAN_CTX, ...partial };
  if (!Array.isArray(ctx.nodes) || !ctx.nodes.length) ctx.nodes = DEFAULT_PLAN_CTX.nodes;
  if (!Array.isArray(ctx.nearNodes) || !ctx.nearNodes.length) ctx.nearNodes = DEFAULT_PLAN_CTX.nearNodes;
  return ctx;
}

/* ---------------- 时间工具 ---------------- */

/** 把毫秒时间戳拆成北京时间的年月日 */
export function bjParts(ms) {
  const d = new Date(ms + TZ_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

/** 北京时间某天某点 -> UTC 毫秒 */
export function bjTime(y, m, d, hh, mm) {
  return Date.UTC(y, m, d, hh, mm) - TZ_OFFSET_MS;
}

/** 某个时刻在北京是几点几分，如 "21:30" */
export function bjHm(ms) {
  const f = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return f.format(new Date(ms)).replace(/^24:/, "00:");
}

/** 周几（北京时间）：1=周一 … 7=周日 */
export function bjDow(ms) {
  const w = new Date(ms + TZ_OFFSET_MS).getUTCDay();
  return w === 0 ? 7 : w;
}

export function fmtLocal(iso) {
  if (!iso) return "无截止";
  return new Date(iso).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toIso(value, field, idx) {
  if (value === null || value === undefined || value === "") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`第 ${idx + 1} 条的 ${field} 不是合法时间：${value}`);
  }
  return d.toISOString();
}

/** 面板传进来的 datetime-local 是「北京时间、没带时区」，得补上 +08:00 */
export function parseUserTime(raw) {
  const s = String(raw || "").trim();
  if (!s) throw new Error("时间不能为空");
  const norm = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)
    ? s + ":00+08:00"
    : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)
      ? s.replace(" ", "T") + ":00+08:00"
      : s;
  const ms = Date.parse(norm);
  if (!Number.isFinite(ms)) throw new Error("看不懂这个时间：" + raw);
  return new Date(ms).toISOString();
}

/* ---------------- 提醒节点（用户可改的那几个点） ---------------- */

export const OFFSET_MIN = 5; // 太近的点没有意义，Dart 还没弹就到点了
export const OFFSET_MAX = 7 * 24 * 60; // 再远就撞上「一周前」那个远期档了
export const OFFSET_MAX_COUNT = 8;

/** 把用户给的分钟数洗干净：整数、落在区间内、去重、从远到近、别超过 8 个 */
export function normalizeOffsets(arr) {
  const out = [];
  for (const v of Array.isArray(arr) ? arr : []) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < OFFSET_MIN || n > OFFSET_MAX) continue;
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => b - a).slice(0, OFFSET_MAX_COUNT);
}

/** 分钟数 → 提醒节点。kind / label 都是给人看的，规则和出厂那几条保持一致 */
export function nearNodeOf(minutes) {
  const m = minutes;
  const kind = m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m}m`;
  let label;
  if (m % 1440 === 0) label = `${m / 1440} 天前截止`;
  else if (m % 60 === 0) label = `${m / 60} 小时后截止`;
  else if (m > 60) label = `${Math.floor(m / 60)} 小时 ${m % 60} 分钟后截止`;
  else label = `${m} 分钟后截止`;
  return { minutes: m, kind, label };
}

/* ---------------- 周期性任务（每天 / 每周） ---------------- */

/**
 * repeat 的取值（都是纯文本，不占新列）：
 *   daily     每天
 *   weekly    每 7 天（锚定建档那天的星期几，老数据用这个）
 *   weekly:3  每周三（1=周一 … 7=周日）
 */
export function parseRepeat(repeat) {
  const s = String(repeat || "").trim().toLowerCase();
  if (s === "daily") return { kind: "daily", dow: null, times: 1 };
  if (s === "weekly") return { kind: "weekly", dow: null, times: 1 };
  // weekly:2 / weekly:2x3 / weeklyx3 —— x 后面是「这周要完成几次」，默认 1
  const m = /^weekly(?:[:\-_]?([1-7]))?(?:[x*](\d{1,2}))?$/.exec(s);
  if (m) {
    return {
      kind: "weekly",
      dow: m[1] ? Number(m[1]) : null,
      times: Math.min(7, Math.max(1, Number(m[2]) || 1)),
    };
  }
  return { kind: "daily", dow: null, times: 1 };
}

/** 给人看的频次：每天 / 每周 / 每周三 */
export function repeatText(repeat) {
  const p = parseRepeat(repeat);
  if (p.kind !== "weekly") return "每天";
  return p.dow ? "每周" + "一二三四五六日"[p.dow - 1] : "每周";
}

/** 周期编号：同一天（每日）或同一周的周一（每周）算同一格，用来判断「这轮打过卡没」 */
export function periodKey(ms, kind) {
  const t = bjParts(ms);
  const dayStart = Date.UTC(t.y, t.m, t.d);
  if (kind !== "weekly") return String(dayStart);
  return String(dayStart - (bjDow(ms) - 1) * 86400e3);
}

/**
 * 周期性任务（每天/每周都要做的事）的下一次时间。
 * 今天这个点还没到就是今天；过了就顺延到明天（每周的顺延 7 天）。
 */
export function nextOccurrence(hm, repeat, fromMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || "").trim());
  const hh = m ? Math.min(23, Math.max(0, Number(m[1]))) : ctx.remindHour;
  const mm = m ? Math.min(59, Math.max(0, Number(m[2]))) : ctx.remindMinute;
  const p = parseRepeat(repeat);
  const t = bjParts(fromMs);
  let at = bjTime(t.y, t.m, t.d, hh, mm);
  if (p.kind === "weekly") {
    if (p.dow) {
      // 先挪到目标星期几；今天就是那天但点已过，下面再往后推一周
      let guard = 0;
      while (bjDow(at) !== p.dow && guard++ < 8) at += 86400e3;
    }
    while (at <= fromMs + 60e3) at += 7 * 86400e3;
    return at;
  }
  while (at <= fromMs + 60e3) at += 86400e3;
  return at;
}

/**
 * 周期性任务只有一条「滚动」的温和节点。
 * 强提醒已经取消（每周/每天加提前量怎么算都别扭），所以这里永远不生成 chase 节点。
 */
export function habitPlan(hm, repeat, fromMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const p = parseRepeat(repeat);
  // 每周要完成多次、这次还没做满时，调用方用 ctx.nextAt 指定「明天同一时刻」继续追；
  // 否则按频次滚到下一轮（每天明天、每周下周二）。
  const atMs = ctx.nextAt ? Math.max(Number(ctx.nextAt), fromMs) : nextOccurrence(hm, repeat, fromMs, ctx);
  return [
    {
      kind: p.kind === "weekly" ? "weekly" : "daily",
      label: p.kind === "weekly" ? "这周还没做" : "今天的功课",
      at: new Date(atMs).toISOString(),
      sent: false,
    },
  ];
}

/* ---------------- 提醒计划 ---------------- */

/**
 * 规则（沿自已验证过的 v1 设计）：
 *  - 7 / 3 / 1 天前，统一在当天 16:30 提醒（人在电脑前的时段）
 *  - 临期按 DDL 倒排：节点见 ctx.nearNodes（出厂默认 1 小时 / 半小时，用户能在设置里自己改）
 *  - 已经错过的档位直接丢弃（自动降级）；一个临期档都排不上则 1 分钟后立刻提醒
 */
export function buildRemindPlan(dueIso, nowMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const dueMs = Date.parse(dueIso);
  if (!Number.isFinite(dueMs)) return [];

  const plan = [];
  let missedRecently = false;

  // 远期档（一周前 / 三天前 / 一天前）：固定在 16:30 弹，免得半夜吵人
  for (const { days, kind, label } of ctx.nodes) {
    const t = bjParts(dueMs - days * 86400e3);
    const atMs = bjTime(t.y, t.m, t.d, ctx.remindHour, ctx.remindMinute);
    if (atMs > nowMs) {
      plan.push({ kind, label, at: new Date(atMs).toISOString(), sent: false });
    } else if (nowMs - atMs <= ctx.graceHours * 3600e3) {
      missedRecently = true; // 刚错过，值得补一刀
    }
  }

  // 临期档（出厂是 1h / 30min，用户可以在设置里换成自己喜欢的点）：从 DDL 往前倒排。
  // 创建时已经过掉的档位直接跳过（自动降级），不补排——补排等于立刻连弹好几只蟑螂。
  let nearCount = 0;
  for (const { minutes: m, kind, label } of ctx.nearNodes) {
    const atMs = dueMs - m * 60e3;
    if (atMs > nowMs + 60e3) {
      plan.push({ kind, label, at: new Date(atMs).toISOString(), sent: false });
      nearCount++;
    }
  }

  // 一个临期档都排不上（剩余时间比最短的那个节点还短）：立刻提醒一次，别让它静默到期
  let immediate = false;
  if (!nearCount && dueMs > nowMs) {
    plan.push({
      kind: "now",
      label: `不到 ${ctx.lockBeforeMinutes} 分钟就截止`,
      at: new Date(nowMs + 60e3).toISOString(),
      sent: false,
    });
    immediate = true;
  } else if (!nearCount && nowMs - dueMs <= ctx.graceHours * 3600e3) {
    // 已经过期但没过太久：还值得提醒一次去补交
    missedRecently = true;
  }

  // 多个节点同时错过 -> 合并成 1 条，不连弹
  if (!immediate && missedRecently) {
    plan.push({
      kind: "late",
      label: "错过的提醒（补发）",
      at: new Date(nowMs + ctx.graceDelayMs).toISOString(),
      sent: false,
    });
  }

  return plan.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
}

/* ---------------- plan 里的节点工具 ---------------- */

export function pickShape(v) {
  const s = String(v || "").trim().toLowerCase();
  return SHAPES.includes(s) ? s : null;
}

export function shapeNode(shape) {
  const s = pickShape(shape);
  if (!s) return null;
  return { kind: SHAPE_KIND, value: s, at: SHAPE_AT, label: s === "big" ? "大任务" : "小动作", sent: true };
}

/** 这条任务被判成什么：有 AI/规则的结论就用结论，没有就是 null（前端会再兜一层） */
export function shapeOf(plan) {
  const n = (Array.isArray(plan) ? plan : []).find((x) => x && x.kind === SHAPE_KIND);
  return n ? pickShape(n.value) : null;
}

/** 把旧的类型节点摘掉，换成一个新的（没有就只摘不补） */
export function withShape(plan, shape) {
  const rest = (Array.isArray(plan) ? plan : []).filter((n) => n && n.kind !== SHAPE_KIND);
  const node = shapeNode(shape);
  return (node ? [node, ...rest] : rest).sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
}

export function planMeta(plan) {
  const arr = Array.isArray(plan) ? plan : [];
  return {
    custom: arr.filter((n) => n && n.kind === "custom"),
    autoOff: arr.some((n) => n && n.kind === MUTED_KIND),
    shape: shapeOf(arr),
  };
}

/** 真正的提醒节点（类型哨兵、监督哨兵、承诺哨兵都不是提醒，数条数、挑下一次的时候都得跳过） */
export function isReminder(n) {
  return (
    Boolean(n) &&
    !n.disabled &&
    n.kind !== MUTED_KIND &&
    n.kind !== SHAPE_KIND &&
    n.kind !== SUPERVISE_KIND &&
    n.kind !== PROMISE_KIND
  );
}

/**
 * 自动档的 sent 如果指向未来，说明是旧计划/改截止后留下的脏状态：
 * 一次「还没到」的提醒不可能已经响过。读列表和巡检前先把它翻回 false。
 * 只修自动档（h/d/today/day0），不碰 chase（promise 合法）和 custom。
 */
export function repairFutureAuto(plan, nowMs = Date.now()) {
  let changed = false;
  const arr = (Array.isArray(plan) ? plan : []).map((n) => {
    if (!n || !n.sent || !/^(?:h\d+|d\d+|today|day0)$/.test(String(n.kind))) return n;
    const t = Date.parse(n.at);
    if (Number.isFinite(t) && t > nowMs + 5 * 60e3) {
      changed = true;
      return { ...n, sent: false };
    }
    return n;
  });
  return { plan: arr, changed };
}

/** 这条任务是不是处在「点了现在就去做」的静默期 */
export function isPromised(plan) {
  return (Array.isArray(plan) ? plan : []).some((n) => n && n.kind === PROMISE_KIND);
}

/** 监督哨兵：没有就是 null */
export function superviseOf(plan) {
  const n = (Array.isArray(plan) ? plan : []).find((x) => x && x.kind === SUPERVISE_KIND);
  return n || null;
}

/** 重建计划，但绝不吞掉用户自己的设置 */
export function rebuildPlan(row, nowMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const { custom, autoOff, shape } = planMeta(row.remind_plan);
  const sup = (Array.isArray(row.remind_plan) ? row.remind_plan : []).filter(
    (n) => n && n.kind === SUPERVISE_KIND
  );
  const auto = autoOff ? [] : buildRemindPlan(row.due_at, nowMs, ctx);
  const out = [...auto, ...custom, ...sup];
  if (autoOff) out.push({ kind: MUTED_KIND, at: MUTED_AT, label: "自动提醒已关闭", sent: true });
  return withShape(out, shape);
}

/** 大任务被小任务接管后该有的计划：亲手设的留着，自动档换成「已关」哨兵 */
export function silentPlan(plan) {
  return withShape(
    [
      ...planMeta(plan).custom,
      ...(Array.isArray(plan) ? plan : []).filter((n) => n && n.kind === SUPERVISE_KIND),
      { kind: MUTED_KIND, at: MUTED_AT, label: "自动提醒已关闭", sent: true },
    ],
    planMeta(plan).shape
  );
}

/** 标一次 final 之后再挂 10 分钟后的那条，直到任务被处理 */
export function withNextFinal(plan, nowMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const out = (Array.isArray(plan) ? plan : []).filter((n) => n && n.kind !== FINAL_KIND);
  out.push({
    kind: FINAL_KIND,
    at: new Date(nowMs + ctx.finalRepeatMinutes * 60e3).toISOString(),
    label: "最后一小时",
    sent: false,
  });
  return out;
}

/* ---------------- 任务类型：大任务 / 小动作 ----------------
 *
 * 判错的代价不对称：
 *   把大任务判成小动作 → 只给了「开个头」，用户还能自己拆，不致命；
 *   把小动作判成大任务 → 一按就拆出一堆子任务，还改了提醒权，很烦。
 * 所以规则宁保守：拿不准往「小动作」偏，把「排工期」收进 ⋯ 里，用户自己点。
 */
const BIG_STRONG =
  /大作业|作业|论文|设计|报告|项目|复习|备考|实验|答辩|申请|策划|调研|演示|开题|结题|期末|期中|课程设计|方案|展示|总结|演讲|PPT/i;
const BIG_WEAK = /写|整理|准备|翻译|画|搭|做|改|读|分析|调研|学习|刷题/;

export function guessShape({ title, action, dueAt } = {}, nowMs = Date.now()) {
  const text = `${title || ""} ${action || ""}`;
  if (BIG_STRONG.test(text)) return "big";
  const horizonH = dueAt ? (Date.parse(dueAt) - nowMs) / 3600e3 : null;
  if (BIG_WEAK.test(text) && horizonH !== null && horizonH > 48) return "big";
  return "small";
}

/** 硬护栏：模型可能把历史公告抽成待办，过期太久的一律丢 */
export function tooOld(dueIso, nowMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  if (!dueIso) return false;
  return Date.parse(dueIso) < nowMs - ctx.maxPastHours * 3600e3;
}

/* ---------------- 延后 ----------------
 *
 * 规则：
 *   - 一次只挪 15 分钟，小幅、可预期
 *   - 绝不越过下一个客观提醒节点，一个区间内只能小幅挪动
 *   - 绝不越过 DDL 本身
 */
export function snoozeTarget(row, minutes, nowMs) {
  const dueMs = Date.parse(row.due_at || "");
  let atMs = nowMs + minutes * 60e3;
  if (Number.isFinite(dueMs)) atMs = Math.min(atMs, dueMs);

  const plan = Array.isArray(row.remind_plan) ? row.remind_plan : [];
  const nextObjective = plan
    .filter((n) => !n.sent && n.kind !== "snooze" && !String(n.label || "").startsWith("延后"))
    .map((n) => Date.parse(n.at))
    .filter((t) => Number.isFinite(t) && t > nowMs + 5e3)
    .sort((a, b) => a - b)[0];
  if (Number.isFinite(nextObjective)) atMs = Math.min(atMs, nextObjective);

  // 兜底：至少往后挪 1 分钟，否则会和当前节点同一时刻，弹窗原地循环
  atMs = Math.max(atMs, nowMs + 60e3);
  return { atMs, minutes: Math.max(1, Math.round((atMs - nowMs) / 60e3)) };
}

/* ---------------- 勿扰期间的兜底 ----------------
 *
 * 勿扰期间唯一允许弹的两档：剩 40 分钟、剩 5 分钟。
 * 进入勿扰时已经不到 40 分钟的任务，第一轮就补一条，避免整段失联。
 *
 * 这里只算「该弹哪些」，不落盘：pings 交给调用方写（写文件是副作用）。
 */
export function dndHits(rows, dnd, now, showing, ctx = DEFAULT_PLAN_CTX) {
  const pings = { ...((dnd && dnd.pings) || {}) };
  const out = [];
  let changed = false;
  // 自动提醒全局关闭时，勿扰的 40/5 兜底也不该把人叫起来
  if (ctx.autoRemind === false) return { hits: out, pings, changed };
  const [m40, m5] = ctx.dndPingMinutes;

  for (const r of rows || []) {
    if (!r.due_at) continue;
    if (isTaskMuted(r.remind_plan)) continue;
    if (showing.has(r.id)) continue;
    // 已经点过「现在就去做」的任务只剩最后一小时那条，40/5 兜底不再插嘴
    if (isPromised(r.remind_plan)) continue;
    const left = Date.parse(r.due_at) - now;
    // 只认「还没到截止、且已经进 40 分钟圈」的任务。
    // 逾期的不算：否则 16:00 截止的任务在 20:00 会被当成「还剩 -240 分钟」全放出来。
    if (!Number.isFinite(left) || left > m40 * 60e3 || left <= 0) continue;

    const mark = { ...(pings[r.id] || {}) };
    const five = m5 * 60e3;
    let label = null;
    if (left <= five) {
      if (mark.m5) continue;
      mark.m5 = true;
      mark.m40 = true; // 最后 5 分钟这条更强，40 分钟那条不再补
      label = "距截止不到 5 分钟";
    } else {
      if (mark.m40) continue;
      mark.m40 = true;
      label = `距截止 ${Math.max(1, Math.round(left / 60e3))} 分钟`;
    }

    pings[r.id] = mark;
    changed = true;
    out.push({
      task: r,
      dnd: true,
      // 伪节点只用于队列展示，不写回 remind_plan
      dueNodes: [{ at: new Date(now).toISOString(), label, kind: "dnd", sent: true }],
    });
  }

  return { hits: out, pings, changed };
}

/* ================= 提醒 v2：追杀时刻 =================
 *
 * 设计（和 v1 最大的区别）：
 *   · 只有两种形态：温和卡片（L1）+ 追杀页（L2），没有中间层
 *   · 追杀时刻存「截止前多少分钟」，跟着 DDL 走，不用重排
 *   · 所有温和节点必须严格早于追杀时刻，晚于它的一律丢弃
 *   · 22:00–07:00 的温和节点顺延到 07:00；追杀时刻不受静默影响
 *   · 用户指定新时刻时，抑制窗口内的旧节点直接作废（不复活）
 */

export const CHASE_KIND = "chase";
export const CHASE_DEFAULT_MINUTES = 60;
export const CHASE_MIN_MINUTES = 5;
export const CHASE_MAX_MINUTES = 7 * 24 * 60;
/** 追杀时刻至少留出 3 分钟，别让「现在创建、现在就弹」 */
export const CHASE_MIN_LEAD_MS = 3 * 60e3;
/** 逾期超过这么久就不再补弹追杀 */
export const CHASE_GRACE_MS = 60 * 60e3;

/** 用户手填时刻的抑制：T 之前全部 + T 之后 20 分钟 */
export const SUPPRESS_AFTER_MS = 20 * 60e3;
/** 「15 分钟后」预设的抑制：(T−15, T+20] */
export const SUPPRESS_BEFORE_MS = 15 * 60e3;

export const QUIET_FROM_HOUR = 22;
export const QUIET_TO_HOUR = 7;

export const KIND_TODAY = "today";
export const KIND_DAY0 = "day0";
export const KIND_D1 = "d1";
export const KIND_D3 = "d3";
export const KIND_H6 = "h6";
export const KIND_H3 = "h3";
export const KIND_MANUAL = "snooze";

/** 自动提醒的出厂四档；设置页可以改数字/单位/那天的时刻 */
export const DEFAULT_AUTO_TIERS = [
  { n: 3, u: "天", at: "16:30" },
  { n: 1, u: "天", at: "16:30" },
  { n: 6, u: "小时", at: "16:30" },
  { n: 3, u: "小时", at: "16:30" },
];

/** 洗一遍设置里的四档：1~30、天/小时、天档的 HH:MM；最多 6 档 */
export function normalizeAutoTiers(list) {
  const out = [];
  const seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const n = Math.round(Number(x && x.n));
    if (!Number.isFinite(n) || n < 1 || n > 30) continue;
    const u = x && x.u === "天" ? "天" : "小时";
    const atRaw = String((x && x.at) || "16:30");
    const m = /^(\d{1,2}):(\d{2})$/.exec(atRaw);
    const hh = m ? +m[1] : 16;
    const mm = m ? +m[2] : 30;
    const at = `${String(Math.min(23, Math.max(0, hh))).padStart(2, "0")}:${String(
      Math.min(59, Math.max(0, mm))
    ).padStart(2, "0")}`;
    const key = `${n}|${u}|${u === "天" ? at : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ n, u, at });
    if (out.length >= 6) break;
  }
  return out;
}

/** 这条任务设的追杀偏移（分钟），拿不到就用默认 60 */
export function chaseMinutesOf(plan, fallback = CHASE_DEFAULT_MINUTES) {
  const n = (Array.isArray(plan) ? plan : []).find((x) => x && x.kind === CHASE_KIND);
  const m = Math.round(Number(n && n.minutes));
  if (!Number.isFinite(m) || m < CHASE_MIN_MINUTES || m > CHASE_MAX_MINUTES) return fallback;
  return m;
}

export function chaseNodeOf(plan) {
  return (Array.isArray(plan) ? plan : []).find((x) => x && x.kind === CHASE_KIND) || null;
}

/**
 * 追杀绝对时刻：跟着 DDL 走，但不早于「现在 + 3 分钟」。
 * 来不及提前 m 分钟时（任务离截止只剩几分钟），最多压到截止前 1 分钟——
 * 绝不能为了凑这 3 分钟的起弹缓冲，把追杀排到 DDL 之后。
 */
export function chaseAtMs(dueMs, minutes, nowMs = Date.now()) {
  if (!Number.isFinite(dueMs)) return null;
  const m = Math.min(CHASE_MAX_MINUTES, Math.max(CHASE_MIN_MINUTES, Math.round(Number(minutes) || 0)));
  const earliest = nowMs + CHASE_MIN_LEAD_MS;
  const latest = dueMs - 60e3;
  const ideal = dueMs - m * 60e3;
  if (ideal >= earliest) return ideal;
  return Math.min(earliest, Math.max(latest, nowMs + 30e3));
}

/** 这条任务的追杀时刻（毫秒），拿不到返回 null */
export function chaseDeadlineMs(row, nowMs = Date.now()) {
  const dueMs = Date.parse((row && row.due_at) || "");
  if (!Number.isFinite(dueMs)) return null;
  return chaseAtMs(dueMs, chaseMinutesOf(row && row.remind_plan), nowMs);
}

/** 22:00–07:00 的温和节点顺延到 07:00（当天或次日） */
export function quietShift(atMs) {
  if (!Number.isFinite(atMs)) return atMs;
  const h = new Date(atMs + TZ_OFFSET_MS).getUTCHours();
  if (h >= QUIET_FROM_HOUR) {
    const p = bjParts(atMs);
    return bjTime(p.y, p.m, p.d + 1, QUIET_TO_HOUR, 0);
  }
  if (h < QUIET_TO_HOUR) {
    const p = bjParts(atMs);
    return bjTime(p.y, p.m, p.d, QUIET_TO_HOUR, 0);
  }
  return atMs;
}

/** 把几个数字拼成「截止前 X 天 Y 小时 Z 分钟」 */
export function chaseText(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mi = m % 60;
  return `截止前 ${d} 天 ${h} 小时 ${mi} 分钟`;
}

export function chaseLabel(minutes) {
  return `追杀时刻（${chaseText(minutes)}）`;
}

/**
 * 生成 v2 计划：温和节点 + 一个追杀节点。
 * 分档按用户 2026-11-24 规格：
 *   · 剩余 ≤ 1 小时：不排温和，直接等追杀
 *   · 1–3 小时：6h / 3h 都已过点，建的时候立刻温和提醒一次
 *   · 3–24 小时：6h、3h
 *   · 24 小时–3 天：+ 提前一天 16:30
 *   · > 3 天：+ 提前三天 16:30
 *   · 所有任务：创建当天 16:30 一个温和节点（过点了就立刻提醒）
 * 任何落在追杀之后、或在静默时段内、或已经过掉的节点都不会出现。
 */
export function buildRemindPlanV2(dueIso, nowMs = Date.now(), ctx = DEFAULT_PLAN_CTX) {
  const dueMs = Date.parse(dueIso);
  if (!Number.isFinite(dueMs)) return [];

  const chaseMin = Math.min(
    CHASE_MAX_MINUTES,
    Math.max(CHASE_MIN_MINUTES, Math.round(Number(ctx.chaseMinutes) || CHASE_DEFAULT_MINUTES))
  );
  const chaseMs = chaseAtMs(dueMs, chaseMin, nowMs);
  const remaining = dueMs - nowMs;

  const out = [];
  const push = (kind, label, atMs) => {
    if (!Number.isFinite(atMs)) return;
    const at = quietShift(atMs);
    if (!Number.isFinite(at) || at < nowMs + 60e3) return;
    if (at >= chaseMs) return; // 必须严格早于追杀
    // 6h/3h 被静默期顺延后会合并到同一天早上：标签必须按「实际排到的时刻」
    // 重新算，不能还写原来的 6 小时——否则 07:00 会显示成「6 小时后截止」。
    const shown =
      /^h\d+$/.test(kind)
        ? nearNodeOf(Math.max(1, Math.round((dueMs - at) / 60e3))).label
        : label;
    out.push({ kind, label: shown, at: new Date(at).toISOString(), sent: false });
  };

  // 剩余不足 1 小时：直接追杀，不再塞温和卡片（规则①）
  if (remaining > 3600e3 && ctx.autoRemind !== false) {
    // 1–3 小时：档位都已过点，建的时候先温和提醒一次
    if (remaining <= 3 * 3600e3) {
      push(KIND_TODAY, "刚记下就要到点了", nowMs + 60e3);
    }

    const tiers = normalizeAutoTiers(ctx.autoTiers);
    for (const t of tiers.length ? tiers : DEFAULT_AUTO_TIERS) {
      if (t.u === "天") {
        const p = bjParts(dueMs - t.n * 86400e3);
        const [hh, mm] = t.at.split(":").map(Number);
        push(
          `d${t.n}`,
          `提前${t.n}天`,
          bjTime(p.y, p.m, p.d, Number.isFinite(hh) ? hh : 16, Number.isFinite(mm) ? mm : 30)
        );
      } else {
        push(`h${t.n}`, `${t.n} 小时后截止`, dueMs - t.n * 3600e3);
      }
    }

    // 创建当天 16:30：任务出现的那天就得让人知道有这回事；已过 16:30 就立刻提醒。
    // 用创建时间算「当天」，否则改截止重排时这一天会跟着漂。
    const createdMs = Number.isFinite(Number(ctx.createdMs)) ? Number(ctx.createdMs) : nowMs;
    const c = bjParts(createdMs);
    const day1630 = bjTime(c.y, c.m, c.d, 16, 30);
    push(KIND_DAY0, "今天先知道一下", day1630 > nowMs ? day1630 : nowMs + 60e3);
  }

  // 同一分钟去重，保留先出现的（越具体的 label 越先 push）
  const seen = new Set();
  const uniq = [];
  for (const n of out.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))) {
    const key = Math.round(Date.parse(n.at) / 60e3);
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(n);
  }

  // 兜底把追杀压到接近截止时（来不及提前 1 小时），标签按实际剩余时间写，
  // 否则面板会出现「16:01 · 截止前 1 小时」这种自相矛盾的显示
  const realMin = Math.max(1, Math.round((dueMs - chaseMs) / 60e3));
  const chaseOff = Boolean(ctx.chaseDisabled);
  uniq.push({
    kind: CHASE_KIND,
    minutes: chaseMin,
    label: chaseOff ? "追杀时刻已关" : chaseLabel(realMin),
    at: chaseOff ? null : new Date(chaseMs).toISOString(),
    sent: chaseOff ? true : false,
    // custom=true 表示「这条任务自己设的追杀时刻」，重排时不会被全局默认覆盖
    ...(ctx.chaseCustom ? { custom: true } : {}),
    ...(chaseOff ? { disabled: true } : {}),
  });
  return uniq;
}

/**
 * 用户指定了新提醒时刻 T，把抑制窗口内的未发温和节点作废。
 *   mode = "manual"：用户手填 —— T 之前全部 + [T, T+20min]
 *   mode = "preset"：点「15 分钟后」/ 自动 —— (T−15min, T+20min]
 * 追杀节点永不被抑制。
 */
export function suppressPlan(plan, atMs, mode = "manual") {
  const T = Number.isFinite(Number(atMs)) ? Number(atMs) : Date.parse(atMs);
  if (!Number.isFinite(T)) return plan;
  const lo = mode === "preset" ? T - SUPPRESS_BEFORE_MS : -Infinity;
  const hi = T + SUPPRESS_AFTER_MS;
  return (Array.isArray(plan) ? plan : []).map((n) => {
    if (!n || n.sent) return n;
    if (n.kind === CHASE_KIND || !isReminder(n)) return n;
    const t = Date.parse(n.at);
    if (!Number.isFinite(t)) return n;
    const hit = mode === "preset" ? t > lo && t <= hi : t <= hi;
    return hit ? { ...n, sent: true } : n;
  });
}

/** 追加一个手动/自动的提醒节点（抑制之后再插入） */
export function withManualNode(plan, atMs) {
  const t = Number.isFinite(Number(atMs)) ? Number(atMs) : Date.parse(atMs);
  if (!Number.isFinite(t)) return Array.isArray(plan) ? plan : [];
  const arr = Array.isArray(plan) ? plan : [];
  return [...arr, {
    kind: KIND_MANUAL,
    label: `手动提醒（${fmtLocal(new Date(t).toISOString())}）`,
    at: new Date(t).toISOString(),
    sent: false,
  }].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** 下一个还没发的提醒节点（面板上的「下一提醒节点」） */
/** 整条任务被「关闭本条提醒」静音了（自动 + 手动一起，chase 另有开关） */
export function isTaskMuted(plan) {
  return (Array.isArray(plan) ? plan : []).some((n) => n && n.kind === MUTED_KIND && n.all);
}

export function nextRemindNode(plan) {
  if (isTaskMuted(plan)) return null;
  const arr = Array.isArray(plan) ? plan : [];
  return (
    arr
      .filter((n) => n && !n.sent && !n.disabled && isReminder(n) && n.kind !== CHASE_KIND)
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))[0] || null
  );
}

/** 这条任务现在该不该弹追杀；逾期超过 1 小时就不补 */
export function chaseHit(row, nowMs = Date.now()) {
  const n = chaseNodeOf(row && row.remind_plan);
  if (!n || n.sent || n.disabled) return null;
  const t = Date.parse(n.at);
  if (!Number.isFinite(t) || t > nowMs) return null;
  const dueMs = Date.parse((row && row.due_at) || "");
  if (Number.isFinite(dueMs) && nowMs - dueMs > CHASE_GRACE_MS) return null;
  return n;
}

/** DDL 变了：按新时间重算追杀节点，并重新武装（sent=false） */
export function rearmChase(plan, dueIso, nowMs = Date.now()) {
  const dueMs = Date.parse(dueIso || "");
  if (!Number.isFinite(dueMs)) return Array.isArray(plan) ? plan : [];
  const minutes = chaseMinutesOf(plan);
  const at = chaseAtMs(dueMs, minutes, nowMs);
  const rest = (Array.isArray(plan) ? plan : []).filter((n) => n && n.kind !== CHASE_KIND);
  return [
    ...rest,
    { kind: CHASE_KIND, minutes, label: chaseLabel(minutes), at: new Date(at).toISOString(), sent: false },
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** 把追杀偏移改成新的分钟数（保留 sent 状态，只改时刻和文案）
 *  opts.custom   = true  → 这条任务自己设的，重排时不被全局默认覆盖
 *  opts.disabled = true  → 这条单独关掉追杀
 *  追杀提前到某条未发温和之前时，那条温和已不可能再响，直接标成作废。
 */
export function setChaseMinutes(plan, minutes, dueIso, nowMs = Date.now(), opts = {}) {
  const m = Math.min(
    CHASE_MAX_MINUTES,
    Math.max(CHASE_MIN_MINUTES, Math.round(Number(minutes) || 0))
  );
  const dueMs = Date.parse(dueIso || "");
  const old = chaseNodeOf(plan);
  const rest = (Array.isArray(plan) ? plan : []).filter((n) => n && n.kind !== CHASE_KIND);
  const at = Number.isFinite(dueMs) ? chaseAtMs(dueMs, m, nowMs) : Date.parse((old && old.at) || "");
  const custom = opts.custom !== undefined ? Boolean(opts.custom) : Boolean(old && old.custom);
  const disabled = opts.disabled !== undefined ? Boolean(opts.disabled) : Boolean(old && old.disabled);
  const node = {
    kind: CHASE_KIND,
    minutes: m,
    label: disabled ? "追杀时刻已关" : chaseLabel(m),
    at: disabled
      ? null
      : Number.isFinite(at)
        ? new Date(at).toISOString()
        : (old && old.at) || null,
    sent: disabled ? true : Boolean(old && old.sent),
    ...(custom ? { custom: true } : {}),
    ...(disabled ? { disabled: true } : {}),
  };
  const chaseMs = node.at ? Date.parse(node.at) : NaN;
  const out = rest.map((n) => {
    if (!Number.isFinite(chaseMs) || !n || n.sent || !isReminder(n) || n.kind === CHASE_KIND) return n;
    const t = Date.parse(n.at);
    return Number.isFinite(t) && t >= chaseMs ? { ...n, sent: true } : n;
  });
  out.push(node);
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** 界面要显示的一条任务的追杀状态：
 *   default = 跟着设置里的全局默认；custom = 这条自己设的；off = 这条不追杀
 */
export function chaseInfo(plan) {
  const n = chaseNodeOf(plan);
  if (!n) return { state: "default", minutes: null, at: null };
  if (n.disabled) return { state: "off", minutes: Number(n.minutes) || null, at: null };
  return {
    state: n.custom ? "custom" : "default",
    minutes: chaseMinutesOf(plan),
    at: n.at || null,
  };
}
