/**
 * 追杀窗口的重开预算。
 *
 * 设计本意：用户强行关窗 → 1 秒后重开，直到任务完成。
 * 但 Windows/Edge 某些情况下窗口会「弹出来立刻自己关掉」，重开逻辑就会变成
 * 每秒一次的无限循环，把机器拖死（甚至把账户锁在登录界面）。
 *
 * 所以给每个任务一份**跨进程**的预算：
 *   - 同一任务最多重开 3 次；
 *   - 其中「2 秒内就被关掉」的快速闪退 **1 次就停**；
 *   - 超过就停止重开，并把追杀标记为已处理（promise），不再骚扰。
 *
 * 快速闪退一次就停，是因为它几乎不可能是用户主动关窗，而是 Edge/窗口本身在崩；
 * 继续重开只会变成每秒一次的循环，把机器拖死。
 *
 * 纯函数，方便单测；文件读写在 remind.mjs 里。
 */

export const BUDGET_WINDOW_MS = 30 * 60e3; // 30 分钟后预算重置
export const MAX_OPENS = 3;                // 同一任务最多重开 3 次
export const MAX_RAPID = 1;                // 快速闪退 1 次就停
export const RAPID_MS = 2000;              // 打开后 2 秒内退出算「快速闪退」

export function guardKey(state) {
  const id = String((state && state.id) || "demo");
  const due = String((state && state.dueAt) || "");
  const mode = String((state && state.mode) || "soft");
  // due 变了就是新的一轮追杀，旧预算不沿用
  return `${id}|${due}|${mode}`;
}

function fresh(now) {
  return { count: 0, rapid: 0, firstAt: now, lastAt: now };
}

/** 读出来的旧数据先过一遍窗口期；过期就丢掉 */
export function normalizeBudget(entry, now) {
  if (!entry || typeof entry !== "object") return fresh(now);
  const firstAt = Number(entry.firstAt) || 0;
  if (!firstAt || now - firstAt > BUDGET_WINDOW_MS) return fresh(now);
  return {
    count: Math.max(0, Number(entry.count) || 0),
    rapid: Math.max(0, Number(entry.rapid) || 0),
    firstAt,
    lastAt: Number(entry.lastAt) || firstAt,
  };
}

/** 窗口退出一次：计数 +1；quick=2 秒内退出，快速失败 +1，否则清零 */
export function bumpBudget(entry, now, quick) {
  const b = normalizeBudget(entry, now);
  b.count += 1;
  b.rapid = quick ? b.rapid + 1 : 0;
  b.lastAt = now;
  return b;
}

/** 超过任一上限就停止重开 */
export function shouldStop(entry, now = Date.now()) {
  const b = normalizeBudget(entry, now);
  return b.count >= MAX_OPENS || b.rapid >= MAX_RAPID;
}

export function clearBudget(budgets, key) {
  if (budgets && typeof budgets === "object") delete budgets[key];
  return budgets || {};
}
