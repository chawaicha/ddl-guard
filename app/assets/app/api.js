/* DDL Guard v4 · 适配层
 * 唯一的数据入口：所有取数、写操作都在这里。
 * 渲染仍由 app.js（原型原样）负责，这里只把旧后端字段归一化成原型需要的形状。
 */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const pad2 = (n) => String(n).padStart(2, "0");
  const DAY = 864e5;

  /* ---------- api ---------- */
  async function get(url) {
    const r = await fetch(url, { cache: "no-store" });
    const d = await r.json().catch(() => ({ ok: false, message: "返回不是 JSON" }));
    if (!r.ok || d.ok === false) throw new Error(d.message || `HTTP ${r.status}`);
    return d;
  }
  async function post(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json().catch(() => ({ ok: false, message: "返回不是 JSON" }));
    if (!r.ok || d.ok === false) throw new Error(d.message || `HTTP ${r.status}`);
    return d;
  }

  /* ---------- 数字 id ↔ uuid ---------- */
  const UID = new Map();
  let SEQ = 0;
  const num = (uuid) => {
    let n = 0;
    for (const [k, v] of UID) if (v === uuid) n = k;
    if (!n) {
      n = ++SEQ;
      UID.set(n, uuid);
    }
    return n;
  };
  const uuidOf = (n) =>
    UID.get(Number(n)) || (typeof n === "string" && n.includes("-") ? n : null);

  /* ---------- 时间文案（只格式化，不解析） ---------- */
  const hm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function dueText(ms, now) {
    if (!isFinite(ms)) return "无截止时间";
    const d = new Date(ms);
    const n = new Date(now);
    if (sameDay(d, n)) return `今天 ${hm(d)}`;
    if (sameDay(d, new Date(now + DAY))) return `明天 ${hm(d)}`;
    return `${d.getMonth() + 1}/${pad2(d.getDate())} ${hm(d)}`;
  }
  function shortDur(ms) {
    const m = Math.max(1, Math.round(ms / 6e4));
    if (m < 60) return `${m} 分钟`;
    const h = Math.floor(m / 60);
    if (h >= 24) return `${Math.floor(h / 24)} 天`;
    const rest = m % 60;
    // 最后两小时精确到分钟：「还剩 1 小时 40 分」——否则「1 小时」会让人以为追杀该弹了
    return h < 2 && rest ? `${h} 小时 ${rest} 分` : `${h} 小时`;
  }
  function longDur(ms) {
    const m = Math.max(1, Math.round(ms / 6e4));
    if (m < 60) return `${m} 分钟`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} 小时`;
    const d = Math.floor(h / 24);
    return h % 24 ? `${d} 天 ${h % 24} 小时` : `${d} 天`;
  }
  function groupOf(ms, now) {
    if (!isFinite(ms)) return "none";
    if (ms < now) return "over";
    const d = new Date(ms);
    if (sameDay(d, new Date(now))) return "today";
    if (sameDay(d, new Date(now + DAY))) return "tomorrow";
    if (ms < now + 7 * DAY) return "week";
    return "later";
  }
  function addedText(iso, now) {
    const ms = Date.parse(iso || "");
    if (!isFinite(ms)) return "";
    if (sameDay(new Date(ms), new Date(now))) return "今天";
    if (sameDay(new Date(ms), new Date(now - DAY))) return "昨天";
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${pad2(d.getDate())}`;
  }

  /* 动词闭集：只有原文里真出现了才拆，拆不到留空（标题保持名词短语） */
  const VERBS = ["做完", "考完", "交", "做", "写", "读", "背", "发", "还", "缴", "约", "考", "取", "找"];
  function verbOf(title) {
    for (const v of VERBS) {
      if (title.startsWith(v) && title.length > v.length + 1) return v;
    }
    return "";
  }

  /* ---------- 旧后端 → 原型形状 ---------- */
  let NOW = Date.now();

  function mapTask(t, now) {
    const ms = t.due_at ? Date.parse(t.due_at) : NaN;
    const parentMs = Number.isFinite(ms) ? ms : null;
    const g = groupOf(ms, now);
    const tv = verbOf(t.title || "");
    /** 子任务的时间可能是模型写坏的「今天 08:00」，父任务却在明天：
        算出来已经过去、父截止还没到，就按整天顺延到下一个同刻。 */
    const kidDueMs = (k) => {
      let km = k.due_at ? Date.parse(k.due_at) : NaN;
      if (!Number.isFinite(km)) {
        const m = /(\d{1,2})[:：](\d{2})/.exec(String(k.due_at || k.due_text || ""));
        if (!m) return Infinity;
        const d = new Date(now);
        d.setHours(+m[1], +m[2], 0, 0);
        km = +d;
      }
      if (km < now && parentMs && parentMs > now) {
        let cand = km;
        for (let i = 0; i < 8; i++) {
          cand += 86400e3;
          if (cand >= now) break;
        }
        if (cand < parentMs) km = cand;
      }
      return km;
    };
    const kidsSrc = (t.kids_src || []).slice().sort((a, b) => kidDueMs(a) - kidDueMs(b));
    const kids = kidsSrc.length
      ? kidsSrc.map((k) => {
          const km = kidDueMs(k);
          return {
            t: k.title,
            at: Number.isFinite(km) ? hm(new Date(km)) : "—",
            done: k.status === "done" ? 1 : 0,
            uid: k.id,
            dueMs: Number.isFinite(km) ? km : null,
            remindPlan: Array.isArray(k.remind_plan) ? k.remind_plan : [],
          };
        })
      : undefined;

    return {
      id: num(t.id),
      uid: t.id,
      g,
      title: tv ? (t.title || "").slice(tv.length).trim() || t.title : t.title || "",
      tv,
      to: undefined,
      sub: t.action || t.due_text || "",
      src: t.source_app ? `${t.source_app} · ${addedText(t.created_at, now)}` : "",
      snip: (t.source_text || "").slice(0, 40),
      due: dueText(ms, now),
      dueMs: isFinite(ms) ? ms : null,
      rel: g === "over" ? `已逾期 ${shortDur(now - ms)}` : isFinite(ms) ? `还剩 ${shortDur(ms - now)}` : `入库 ${addedText(t.created_at, now) || "今天"}`,
      age: g === "over" ? longDur(now - ms) : "",
      added: addedText(t.created_at, now),
      kids,
      checks: [],
      repeat: t.repeat || "",
      snoozed: t.status === "snoozed",
      streak: Number(t.streak || 0),
      lastDone: t.last_done_at || null,
      remindPlan: Array.isArray(t.remind_plan) ? t.remind_plan : [],
      raw: t.source_text || "",
    };
  }

  function hydrate(tasks) {
    T.length = 0;
    Object.keys(ORIGINALS).forEach((k) => delete ORIGINALS[k]);

    // snoozed = 用户点了「延后」，还是一件事，只是这轮提醒推迟了，不能从面板上消失
    const top = tasks.filter((t) => !t.parent_id && (t.status === "pending" || t.status === "snoozed"));
    const byParent = new Map();
    for (const t of tasks) {
      if (t.parent_id) {
        if (!byParent.has(t.parent_id)) byParent.set(t.parent_id, []);
        byParent.get(t.parent_id).push(t);
      }
    }
    const mapped = top
      .map((t) => mapTask({ ...t, kids_src: byParent.get(t.id) || [] }, NOW))
      .sort((a, b) => {
        const am = a.g === "none" ? Infinity : Number.isFinite(a.dueMs) ? a.dueMs : dueOf(a);
        const bm = b.g === "none" ? Infinity : Number.isFinite(b.dueMs) ? b.dueMs : dueOf(b);
        return am - bm;
      });

    for (const t of mapped) {
      t.checks = CHECKS[t.uid] || [];
      T.push(t);
      if (t.raw) ORIGINALS[t.id] = t.raw;
      delete t.raw;
    }

    // 习惯（周期任务）单独成列，不进今天页
    HABITS.length = 0;
    for (const t of top.filter((x) => x.repeat)) {
      const rt = String(t.repeat);
      const weekly = rt.startsWith("weekly");
      const dow = weekly ? (rt.split(":")[1] || "").split("x")[0] : "";
      const doneToday = t.last_done_at && sameDay(new Date(t.last_done_at), new Date(NOW));
      // 习惯的 due_at 恒为 null（时间记在 remind_plan 第一个节点上），不从这里取就会显示成「每天 · 没有时间」
      const firstAt =
        t.due_at || (Array.isArray(t.remind_plan) ? t.remind_plan.map((n) => n && n.at).find(Boolean) : null) || null;
      HABITS.push({
        id: num(t.id),
        uid: t.id,
        name: t.title,
        period: weekly ? "每周" : "每天",
        weekday: dow ? "日一二三四五六"[Number(dow) % 7] : "",
        time: firstAt ? hm(new Date(firstAt)) : "",
        streak: Number(t.streak || 0),
        done: !!doneToday,
      });
    }
    // 周期任务不重复出现在今天列表
    for (let i = T.length - 1; i >= 0; i--) if (T[i].repeat) T.splice(i, 1);
  }

  function dueOf(t) {
    const m = /(\d{1,2}):(\d{2})/.exec(t.due || "");
    const d = new Date(NOW);
    if (!m) return Infinity;
    d.setHours(+m[1], +m[2], 0, 0);
    return +d;
  }

  function hydrateDone(list) {
    DONELIST.length = 0;
    for (const t of list.slice(0, 50)) {
      const ms = Date.parse(t.done_at || t.updated_at || "");
      const w = isFinite(ms)
        ? sameDay(new Date(ms), new Date(NOW))
          ? `今天 ${hm(new Date(ms))}`
          : `${new Date(ms).getMonth() + 1}/${pad2(new Date(ms).getDate())} ${hm(new Date(ms))}`
        : "没有完成时间记录";
      DONELIST.push([t.title, w, t.extra ? null : num(t.id)]);
    }
    DONE_STATS.n = list.length;
    // 今天完成了几件：右栏进度条的绿段靠它，否则永远是 0%
    DONE_STATS.todayN = list.filter((t) => {
      const ms = Date.parse(t.done_at || t.updated_at || "");
      return isFinite(ms) && sameDay(new Date(ms), new Date(NOW));
    }).length;
    const gap = list
      .filter((t) => t.due_at && t.done_at)
      .map((t) => Date.parse(t.due_at) - Date.parse(t.done_at))
      .filter((x) => isFinite(x) && x > 0);
    DONE_STATS.early = gap.length ? (gap.reduce((a, b) => a + b, 0) / gap.length / 36e5).toFixed(1) : null;
  }

  const DONE_STATS = { n: 0, early: null, todayN: 0 };
  /* 提交前核对：uuid → ["命名格式", ...]，由 /api/checks 一次带回来 */
  const CHECKS = {};

  async function reload() {
    const d = await get("/api/tasks");
    NOW = d.now || Date.now();
    try {
      const c = await get("/api/checks");
      Object.keys(CHECKS).forEach((k) => delete CHECKS[k]);
      Object.assign(CHECKS, c.checks || {});
    } catch {}
    hydrate(d.tasks || []);
    try {
      hydrateDone((await get("/api/done")).tasks || []);
    } catch {
      hydrateDone([]);
    }
    // 追杀时刻的全局默认跟着库走：设置页改一处，详情页的「跟随全局」一起变
    try {
      const st = await get("/api/settings");
      if (st && st.chase) {
        S.chaseOn = st.chase.enabled !== false;
        S.chaseMin = Number(st.chase.minutes) || 60;
        if (typeof paintChaseSetting === "function") paintChaseSetting();
      }
      if (st && st.digestAt) {
        S.digestAt = st.digestAt;
        if (typeof paintDigestSetting === "function") paintDigestSetting();
      }
      if (st && typeof st.autoRemind === "boolean") S.autoRemind = st.autoRemind;
      if (st && Array.isArray(st.autoTiers) && st.autoTiers.length) S.autoTiers = st.autoTiers;
      if (typeof paintAutoSetting === "function") paintAutoSetting();
    } catch {}
    // 勿扰是后端状态（dnd.json）；刷新页面/换设备都要把开关和结束时刻读回来
    try {
      const d = await get("/api/dnd");
      S.dnd = !!d.on;
      S.dndUntil = d.on ? Date.parse(d.until) || 0 : 0;
      if (d.minutes) S.dndFor = Number(d.minutes) || S.dndFor;
      if (typeof paintDndButton === "function") paintDndButton();
      if (typeof paintDndSetting === "function") paintDndSetting();
      if (typeof paintDigestSetting === "function") paintDigestSetting();
    } catch {}
    S.health = "ok";
    S.done.clear();
    S.gone.clear();
    S.trash.length = 0;
    // 回收站：库里 status=dropped 的任务（以前只存在内存里，刷新就空）
    try {
      const tr = await get("/api/trash");
      for (const r of tr.tasks || []) {
        const at = Date.parse(r.deleted_at || r.updated_at || "");
        S.trash.push({
          t: {
            id: r.kind === "keep" ? r.id : num(r.id),
            uid: r.id,
            title: r.title || "（没有标题）",
          },
          kind: r.kind || "task",
          keepId: r.keep_id || null,
          at: Number.isFinite(at) ? at : 0,
        });
      }
      // 回收站按删除时间倒序：最近删的排最前
      S.trash.sort((a, b) => b.at - a.at);
    } catch {}
    S.sup.clear();
    PENDING.length = 0;
    KEEP.length = 0;
    CONF.length = 0;
    // 待确认：从本机 conf.json 载入（勾掉带核对项的任务、用户选「是」的那些条）
    try {
      const cf = await get("/api/conf");
      for (const r of cf.items || []) {
        CONF.push({
          id: r.id || "c" + Math.random().toString(36).slice(2, 8),
          title: r.title || "（没有标题）",
          src: r.src || "完成时补记",
          due: r.due || "",
          doneAt: r.doneAt || "刚刚",
          waited: Number(r.waited) || 0,
          state: r.state || "wait",
          to: r.to || "",
          ch: r.ch || "",
          shot: r.shot || "",
          shotSrc: r.shotSrc || "",
          note: r.note || "",
        });
      }
    } catch {}
    // 备忘：从本机 keep.json 载入（以前只在内存，刷新即空）
    try {
      const kp = await get("/api/keep");
      for (const r of kp.items || []) {
        KEEP.push({
          id: r.id || "k" + Math.random().toString(36).slice(2, 8),
          title: r.title || "（没有标题）",
          src: r.src || "手动记的",
          snip: r.snip || "",
          raw: r.raw || "",
          at: Number(r.at) || Date.now(),
        });
      }
    } catch {}
    paint();
    paintRail();
  }

  /* ---------- 写操作 ---------- */
  async function done(id) {
    const u = uuidOf(id);
    if (!u) return toast("这条还没落库，稍后再试");
    // 有核对项就先问一句；点「取消」什么都不发生，任务保持未完成
    const t = T.find((x) => String(x.uid) === String(u));
    let toConf = false;
    if (t && t.checks && t.checks.length) {
      const ok = await askChecks(t);
      if (!ok) {
        // 取消 = 这条不算完成，什么都不写
        paint();
        return false;
      }
      // 核对确认完之后，再问一句要不要记进「待确认」
      toConf = await askToConf(t);
    }
    try {
      await post("/api/action", { id: u, type: "done" });
      // 用户选了「是」：完成之后记进「待确认」，等对方确认收到
      if (toConf) {
        try {
          await post("/api/conf", { title: t.title, due: t.due || "", taskId: u });
        } catch (err) {
          toast("待确认没记上：" + err.message);
        }
      }
      clearChk(u);
      await reload();
      toast("已完成", null);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }
  async function undone(id) {
    const u = uuidOf(id);
    if (!u) return;
    try {
      await post("/api/action", { id: u, type: "undone" });
      await reload();
    } catch (e) {
      toast(e.message);
    }
  }
  async function del(id) {
    const u = uuidOf(id);
    if (!u) return toast("这条还没落库");
    try {
      await post("/api/action", { id: u, type: "delete" });
      await reload();
      toast("已移入回收站");
    } catch (e) {
      toast(e.message);
    }
  }
  async function create(payload) {
    const d = await post("/api/task", payload);
    // POST 成功就说明真进库了；列表刷新慢或失败不该让弹窗卡住、更不该报「没存上」
    try {
      await reload();
    } catch {
      setTimeout(() => reload().catch(() => {}), 1500);
    }
    return d;
  }
  /* 单条任务的追杀时刻：{minutes} / {at} / {reset:true} / {off:true} */
  async function setChase(id, payload) {
    const u = uuidOf(id);
    if (!u) return toast("这条还没落库，稍后再试");
    return post("/api/chase", { id: u, ...payload });
  }
  /* 设置里的全局默认：只影响没单独设过的任务 */
  async function saveChaseDefault(patch) {
    const r = await post("/api/settings", { chase: patch });
    if (r && r.chase) {
      S.chaseOn = r.chase.enabled !== false;
      S.chaseMin = Number(r.chase.minutes) || 60;
      if (typeof paintChaseSetting === "function") paintChaseSetting();
    }
    await reload();
    return r;
  }
  async function edit(id, payload) {
    const u = uuidOf(id);
    if (!u) return toast("这条还没落库");
    await post("/api/edit", { id: u, ...payload });
    await reload();
  }

  /* ---------- 覆盖原型里直接改内存的写操作 ---------- */
  function patchApi() {
    if (typeof commitSay !== "function") return;

    commitSay = async function () {
      const raw = $("#addSay").value.trim();
      if (!raw) {
        toast("先写一句，日期时间直接说就行：周五下午交实验报告");
        $("#addSay").focus();
        return;
      }
      const r = parseSay(raw);
      // 库里写一次要一两秒（模型判体量最多等 2.5 秒），按钮必须当场变成「在存…」：
      // 否则用户以为没点上，一刷新就把请求掐断，那条任务就真没了。
      const btn = $("#addOk");
      if (btn && btn.dataset.busy === "1") return;
      const label = btn ? btn.textContent : "";
      if (btn) {
        btn.dataset.busy = "1";
        btn.disabled = true;
        btn.textContent = "在存…";
      }
      try {
        // 预览已经拆好了就直接带上（标题 / 说明 / 核对项 / 截止），
        // 省掉后端再问一次模型，也避免两次模型结果不一样。
        const fld = $("#addDue");
        const manualMs = fld && fld.value.trim() ? ADD_DUE_MS : null;
        const p = typeof ADD_PARSED !== "undefined" && ADD_PARSED ? ADD_PARSED : null;
        // 模型解析出来的截止优先：ADD_DUE_MS 会被下面的本地回退反复改成 23:59，
        // 用户在模型结果回来之前点「记下」，截止就会错成 23:59（追杀却是对的）。
        const autoMs = (p && p.ms) || ADD_DUE_MS || null;
        // 单条追杀时刻：那句话里说出来的 > 弹窗里自己点的时间 > 不传（跟全局默认）
        const chaseMin = (() => {
          if (p && p.chase_minutes) return p.chase_minutes;
          if (typeof ADD_CHASE_MS === "number" && ADD_CHASE_MS) {
            const dueMs = manualMs || autoMs;
            if (dueMs) {
              const m = Math.round((dueMs - ADD_CHASE_MS) / 60000);
              if (m >= 5) return m;
            }
          }
          return undefined;
        })();
        // 核对项：那句话自己抽出来的 + 「核对项」那一栏手填的，去重后最多 3 条
        const cks =
          typeof mergeChecks === "function"
            ? mergeChecks(p && p.checks, ADD_CHK_EXTRA)
            : (p && p.checks) || [];
        const d = await create({
          say: raw,
          title: p && p.title ? p.title : undefined,
          action: $("#addNote").value.trim() || (p && p.action) || null,
          checks: cks.length ? cks : undefined,
          due_at: manualMs ? new Date(manualMs).toISOString() : autoMs ? new Date(autoMs).toISOString() : null,
          chase_minutes: chaseMin,
          // 那句话里说出来的温和提醒：预览解析出来的，原样交给后端落成节点
          remind_offset_minutes: p && p.remind_offset_minutes ? p.remind_offset_minutes : undefined,
          remind_at: p && p.remind_at ? p.remind_at : undefined,
        });
        $("#addModal").classList.remove("on");
        $("#addSay").value = "";
        $("#addNote").value = "";
        ADD_DUE_MS = null;
        ADD_CHASE_MS = null;
        if (typeof ADD_PARSED !== "undefined") ADD_PARSED = null;
        ADD_CHK_EXTRA = [];
        const ac3 = $("#addChkSay");
        if (ac3) {
          ac3.value = "";
          const o4 = ac3.parentElement.querySelector("[data-chk-out]");
          if (o4) o4.innerHTML = "";
        }
        const ad2 = $("#addDue");
        if (ad2) {
          ad2.value = "";
          const o2 = ad2.parentElement.querySelector("[data-when-out]");
          if (o2) o2.innerHTML = "";
        }
        const ac2 = $("#addChaseAt");
        if (ac2) {
          ac2.value = "";
          const o3 = ac2.parentElement.querySelector("[data-when-out]");
          if (o3) o3.innerHTML = "";
        }
        $("#addParsed").innerHTML = "";
        $("#addMore").classList.add("hide");
        $("#addMoreBtn").setAttribute("aria-expanded", "false");
        $("#addMoreBtn").textContent = "再补充 ›";
        S.view = "today";
        S.q = "";
        $("#q").value = "";
        paint();
        paintRail();
        window.scrollTo(0, 0);
        toast(`记下了：${d.title || r.title}`);
      } catch (e) {
        toast("没存上：" + e.message);
      } finally {
        if (btn) {
          btn.disabled = false;
          delete btn.dataset.busy;
          btn.textContent = label || "记下";
        }
      }
    };

    commitDueInput = async function (inp) {
      const r = await whenResolve(inp);
      if (!r || !r.ok) {
        paintWhen(inp);
        return toast("没听懂，换种说法：明晚八点 / 周五 17:30");
      }
      paintWhenOut(inp, r);
      if (!curDrawerId) return;
      try {
        await edit(curDrawerId, { due_at: new Date(r.ms).toISOString() });
        refreshDrawer();
        toast(`改到 ${fmtAt(r.ms)}，分组、提醒、追杀时刻跟着重排`);
      } catch (e) {
        toast(e.message);
      }
    };

    /* 当前详情页对应的是哪条记录（大任务 or 里面的某一步） */
    const remTarget = function () {
      const t = T.find((x) => String(x.id) === String(curDrawerId));
      if (!t) return null;
      if (curDrawerKid != null) {
        const k = (t.kids || [])[Number(curDrawerKid)];
        return k && k.uid ? { uid: k.uid, plan: k.remindPlan || [] } : null;
      }
      return { uid: t.uid, plan: t.remindPlan || [] };
    };

    /* 后端一次写要一两秒，先在本地动一下，用户点了立刻有反馈；失败再拉回来 */
    addReminder = async function (ms, phrase) {
      if (!ms || !isFinite(ms)) return toast("那个时间没听懂，比如「今晚八点」「提前两小时」");
      const tgt = remTarget();
      if (!tgt) return toast("这条还没落库");
      const iso = new Date(ms).toISOString();
      if ((tgt.plan || []).some((n) => n && n.kind === "custom" && Math.abs(Date.parse(n.at) - ms) <= 60e3))
        return toast("这个时间附近已经有一条提醒了");
      const tmp = { kind: "custom", at: iso, label: phrase || "", sent: false };
      tgt.plan.push(tmp);
      refreshDrawer();
      try {
        await post("/api/remind", { id: tgt.uid, at: iso, label: phrase || "" });
        await reload();
        refreshDrawer();
        toast(`加了一条提醒：${fmtAt(ms)} 会响一次`);
      } catch (e) {
        tgt.plan.splice(tgt.plan.indexOf(tmp), 1);
        refreshDrawer();
        toast(e.message);
      }
    };

    delReminder = async function (atIso) {
      const tgt = remTarget();
      if (!tgt) return toast("这条还没落库");
      const ms = Date.parse(atIso);
      const plan = tgt.plan;
      const gone = [];
      for (let i = plan.length - 1; i >= 0; i--) {
        const n = plan[i];
        if (n && n.kind === "custom" && Math.abs(Date.parse(n.at) - ms) <= 60e3) gone.push(...plan.splice(i, 1));
      }
      if (!gone.length) return toast("没找到这条提醒，刷新一下");
      refreshDrawer();
      try {
        await post("/api/remind", { id: tgt.uid, del: atIso });
        await reload();
        refreshDrawer();
        toast(`删掉了一条提醒（${fmtAt(ms)}）`);
      } catch (e) {
        await reload();
        refreshDrawer();
        toast(e.message);
      }
    };

    setAutoRemind = async function (on) {
      const tgt = remTarget();
      if (!tgt) return toast("这条还没落库");
      try {
        await post("/api/remind", { id: tgt.uid, auto: !!on });
        await reload();
        refreshDrawer();
        toast(on ? "自动四档已恢复（响过的不重弹）" : "这条只按你设的时间响");
      } catch (e) {
        toast(e.message);
      }
    };

    /* AI：步骤只出文字；拆解会真的建子任务（各自带截止和提醒） */
    aiSteps = async function (id, force) {
      const u = uuidOf(id);
      if (!u) throw new Error("这条还没落库");
      return post("/api/steps", { id: u, force: !!force });
    };

    aiSplit = async function (id, force) {
      const u = uuidOf(id);
      if (!u) throw new Error("这条还没落库");
      const r = await post("/api/subtasks", { id: u, force: !!force });
      return r;
    };

    /* 监督：状态、创建、撤销都在后端（remind_plan 里的 supervise 哨兵 + token） */
    supGet = async function (id) {
      const u = uuidOf(id);
      if (!u) throw new Error("这条还没落库");
      return get("/api/supervise?id=" + encodeURIComponent(u));
    };

    supList = async function () {
      return get("/api/supervise");
    };

    supSave = async function (id, name, email, targetId) {
      const u = uuidOf(id);
      if (!u) throw new Error("这条还没落库");
      const body = { id: u, name: name || "", email: email || "" };
      if (targetId) body.targetId = targetId;
      return post("/api/supervise", body);
    };

    supCancel = async function (id, targetId) {
      const u = uuidOf(id);
      if (!u) throw new Error("这条还没落库");
      const body = { id: u, cancel: true };
      if (targetId) body.targetId = targetId;
      return post("/api/supervise", body);
    };

    toggleHabit = async function (id) {
      const h = HABITS.find((x) => String(x.id) === String(id));
      if (!h) return;
      try {
        await post("/api/action", { id: h.uid, type: h.done ? "undone" : "done" });
        await reload();
        toast(h.done ? "已撤回今天的打卡" : "打卡成功");
      } catch (e) {
        toast(e.message);
      }
    };

    submitHabit = async function () {
      // 输入框 id 是 habitAddSay（老版本叫过 habitSay，取错就 null.value 抛错，按钮点了没反应）
      const sayEl = $("#habitAddSay");
      const raw = sayEl ? sayEl.value.trim() : "";
      if (!raw) {
        toast("说一句就行：每天早上七点跑步 / 每周五交实验报告");
        if (sayEl) sayEl.focus();
        return;
      }
      const r = parseHabit(raw);
      if (!r || !r.name) {
        toast("没听懂，试试「每天早上七点跑步」「每周五交实验报告」");
        if (sayEl) sayEl.focus();
        return;
      }
      // 库里写一次要一两秒，按钮必须当场变成「在存…」，否则用户以为没点上
      const btn = $("#habitAddOk");
      if (btn && btn.dataset.busy === "1") return;
      const label = btn ? btn.textContent : "";
      if (btn) {
        btn.dataset.busy = "1";
        btn.disabled = true;
        btn.textContent = "在存…";
      }
      // tasks.mjs 要 weekly:0~6（0=周日），parseHabit 给的是中文「五」
      const DOW = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
      const repeat = r.period === "每周" ? "weekly:" + (DOW[r.weekday] ?? 1) : "daily";
      try {
        await post("/api/habit", {
          title: r.name,
          time: r.time || "21:30",
          repeat,
        });
        $("#habitAddModal").classList.remove("on");
        if (sayEl) sayEl.value = "";
        const pv = $("#habitAddParsed");
        if (pv) pv.innerHTML = "";
        await reload();
        toast(`记下了习惯「${r.name}」· ${r.period}${r.time ? " " + r.time : ""}`);
      } catch (e) {
        toast("没存上：" + e.message);
      } finally {
        if (btn) {
          btn.disabled = false;
          delete btn.dataset.busy;
          btn.textContent = label || "记下";
        }
      }
    };

    /* ---- 备忘：落 data/keep.json，刷新不丢 ---- */
    submitKeep = async function () {
      const raw = $("#keepAddText").value.trim();
      if (!raw) {
        toast("写一句要留底的内容就行：图书馆 11/25 起 22:00 闭馆");
        $("#keepAddText").focus();
        return;
      }
      try {
        await post("/api/keep", {
          title: keepTitle(raw),
          src: "手动记的",
          snip: raw.replace(/\s+/g, " ").trim().slice(0, 64),
          raw,
          at: Date.now(),
        });
        $("#keepAddModal").classList.remove("on");
        if (S.view !== "keep") S.view = "keep";
        await reload();
        toast(`已记进备忘「${keepTitle(raw)}」· 不进今天，也不提醒`);
      } catch (e) {
        toast("没存上：" + e.message);
      }
    };

    delKeep = async function (id) {
      const btn = document.querySelector(`[data-keep-del="${String(id).replace(/"/g, "")}"]`);
      if (btn && btn.dataset.armed !== "1") {
        btn.dataset.armed = "1";
        btn.textContent = "再点一次确认";
        clearTimeout(btn._armTimer);
        btn._armTimer = setTimeout(() => {
          if (!btn.isConnected) return;
          btn.dataset.armed = "";
          btn.textContent = "删掉";
        }, 4000);
        return;
      }
      if (!btn && !window.confirm("删掉这条备忘？会移入回收站，可以恢复。")) return;
      if (btn) {
        btn.disabled = true;
        btn.textContent = "删除中…";
      }
      try {
        await post("/api/keep", { del: String(id) });
        await reload();
        toast("已移入回收站，30 天内可以恢复");
      } catch (e) {
        if (btn) {
          btn.disabled = false;
          btn.dataset.armed = "";
          btn.textContent = "删掉";
        }
        toast("没删掉：" + e.message);
      }
    };

    // app.js 把「记下」直接绑到了旧函数，替换后要重新绑一次
    const keepAddBtn = $("#keepAddOk");
    if (keepAddBtn) keepAddBtn.onclick = submitKeep;

    saveKeepAsTask = async function (id) {
      const k = KEEP.find((x) => String(x.id) === String(id));
      if (!k) return;
      const row = $(`[data-keep-item="${id}"]`);
      if (!row) return;
      const ti = row.querySelector("[data-keep-title]");
      const du = row.querySelector("[data-keep-due]");
      const title = (ti.value || "").trim();
      if (!title) {
        ti.style.borderColor = "var(--red)";
        ti.focus();
        toast("写个任务名称，再放进去");
        return;
      }
      const rawDue = (du.value || "").trim();
      let dueAt = null;
      if (rawDue) {
        const pr = parseWhenText(rawDue, { mode: "due" });
        if (!pr.ok) {
          du.classList.add("bad");
          du.focus();
          toast("那个时间没听懂，比如「明晚八点」");
          return;
        }
        dueAt = new Date(pr.ms).toISOString();
      }
      try {
        await create({ title, action: k.snip || null, due_at: dueAt, source_text: k.raw || null });
        await post("/api/keep", { del: String(id) });
        await reload();
        toast(`已变成任务「${title}」`);
      } catch (e) {
        toast("没存上：" + e.message);
      }
    };

    /* ---- 待确认：状态与交付字段落盘（以前只改内存） ---- */
    const _cfSetState = cfSetState;
    cfSetState = function (id, state, msg) {
      _cfSetState(id, state, msg);
      // 对方确认后服务端会往「已完成」补一条本地完成记录；重拉一次才看得到
      post("/api/conf", { id, state })
        .then(() => reload())
        .catch((e) => toast("状态没保存：" + e.message));
    };
    persistConfState = async function (id, state) {
      await post("/api/conf", { id, state });
      await reload();
    };
    let cfSaveTimer = null;
    document.addEventListener("input", (e) => {
      const el = e.target.closest && e.target.closest("[data-cf-to],[data-cf-ch-in],[data-cf-note]");
      if (!el) return;
      const id = el.dataset.cfTo || el.dataset.cfChIn || el.dataset.cfNote;
      const c = CONF.find((x) => x.id === id);
      if (!c) return;
      if (el.dataset.cfTo) c.to = el.value;
      if (el.dataset.cfChIn) c.ch = el.value;
      if (el.dataset.cfNote) c.note = el.value;
      clearTimeout(cfSaveTimer);
      cfSaveTimer = setTimeout(() => {
        post("/api/conf", { id, to: c.to, ch: c.ch, note: c.note, shot: c.shot, shotSrc: c.shotSrc }).catch(() => {});
      }, 500);
    });

    /* ---- 详细说明：落库（以前只改内存） ---- */
    document.addEventListener("change", (e) => {
      if (!e.target || e.target.id !== "fSub") return;
      const id = curDrawerId;
      if (!id) return;
      edit(id, { action: String(e.target.value || "").trim() }).catch((err) => toast("说明没保存：" + err.message));
    });

    /* ---- 盘点时间：落 settings.json ---- */
    const _setDigestAt = setDigestAt;
    setDigestAt = function (v) {
      _setDigestAt(v);
      post("/api/settings", { digestAt: v }).catch((e) => toast("盘点时间没保存：" + e.message));
    };

  }

  /* ---------- 捕获阶段接管点击：后端写成功后再重绘 ---------- */
  document.addEventListener(
    "click",
    (e) => {
      const t = e.target.closest ? e.target : null;
      if (!t) return;
      const tick = t.closest("[data-tick]");
      if (tick) {
        e.preventDefault();
        e.stopPropagation();
        done(tick.dataset.tick);
        return;
      }
      const kid = t.closest("[data-kid]");
      if (kid) {
        e.preventDefault();
        e.stopPropagation();
        const p = T.find((x) => String(x.id) === String(kid.dataset.kid));
        const k = p && p.kids && p.kids[Number(kid.dataset.ki)];
        if (!k) return;
        if (!k.uid) return toast("这一步还没有独立任务行，先在后端拆一次");
        post("/api/action", { id: k.uid, type: k.done ? "undone" : "done" })
          .then(() => {
            reload();
            if (refreshDrawer) refreshDrawer();
          })
          .catch((err) => toast(err.message));
        return;
      }
      const chReset = t.closest("[data-chase-reset]");
      if (chReset) {
        e.preventDefault();
        e.stopPropagation();
        setChase(chReset.dataset.chaseReset, { reset: true })
          .then((r) => {
            if (!r) return;
            toast(r.note || "已恢复跟随默认");
            reload().then(() => typeof refreshDrawer === "function" && refreshDrawer());
          })
          .catch((err) => toast(err.message));
        return;
      }
      const chOff = t.closest("[data-chase-off]");
      if (chOff) {
        e.preventDefault();
        e.stopPropagation();
        const target = T.find((x) => String(x.uid || x.id) === String(chOff.dataset.chaseOff));
        const wasOff = target && chaseStateOf(target).state === "off";
        setChase(chOff.dataset.chaseOff, wasOff ? { reset: true } : { off: true })
          .then((r) => {
            if (!r) return;
            toast(r.note || (wasOff ? "追杀时刻已恢复" : "这条不弹追杀了"));
            reload().then(() => typeof refreshDrawer === "function" && refreshDrawer());
          })
          .catch((err) => toast(err.message));
        return;
      }
      const dl = t.closest("[data-del]");
      if (dl) {
        e.preventDefault();
        e.stopPropagation();
        del(dl.dataset.del);
        return;
      }
      const ud = t.closest("[data-undone]");
      if (ud) {
        e.preventDefault();
        e.stopPropagation();
        undone(ud.dataset.undone);
        return;
      }
      const rs = t.closest("[data-restore]");
        if (rs) {
          e.preventDefault();
          e.stopPropagation();
          const rid = String(rs.dataset.restore || "");
          if (rid.startsWith("keep:")) {
            post("/api/keep", { restore: rid.slice(5) })
              .then(() => reload())
              .then(() => toast("已恢复，回到备忘"))
              .catch((err) => toast("恢复失败：" + err.message));
            return;
          }
          const u = uuidOf(rid);
          if (!u) return toast("这条还没落库");
          post("/api/action", { id: u, type: "restore" })
            .then(() => reload())
            .then(() => toast("已恢复，回到待办"))
            .catch((err) => toast("恢复失败：" + err.message));
          return;
        }
    },
    true
  );

  /* 改标题：原型已先改内存，这里补一次持久化（说明字段旧后端没有列，先不落） */
  document.addEventListener(
    "change",
    (e) => {
      if (!e.target || e.target.id !== "fTitle") return;
      const id = curDrawerId;
      const v = String(e.target.value || "").trim();
      if (!id || !v) return;
      edit(id, { title: v }).catch((err) => toast(err.message));
    },
    false
  );

  /* ---------- 启动 ---------- */
  window.DDG = { reload, get, post, uuidOf, done, undone, del, edit, create, setChase, saveChaseDefault, stats: DONE_STATS };

  /* 每页一个地址：#/today #/timeline #/habit #/confirm #/keep #/done #/trash #/settings */
  const VIEWS = ["today", "timeline", "habit", "confirm", "keep", "done", "trash", "settings"];
  function applyHash() {
    const v = location.hash.replace(/^#\/?/, "") || "today";
    if (!VIEWS.includes(v)) return;
    if (v === "settings") {
      S.view = "today";
      paint();
      openSet();
      return;
    }
    if (S.view !== v) {
      S.view = v;
      paint();
    }
  }
  window.addEventListener("hashchange", applyHash);
  document.addEventListener(
    "click",
    (e) => {
      const n = e.target.closest && e.target.closest("[data-v],[data-go]");
      if (!n) return;
      const v = n.dataset.v || n.dataset.go;
      if (VIEWS.includes(v)) {
        try {
          location.hash = "#/" + v;
        } catch {}
      }
    },
    true
  );

  // 剪贴板 worker 在后台即时建任务：页面每 5 秒轻量刷新一次，复制后几秒内就能看到。
  // 用户正在输入、或开着弹层/详情抽屉时跳过，避免把正在编辑的内容刷掉。
  setInterval(() => {
    try {
      if (document.hidden) return;
      if (document.querySelector(".modal.on, #drawer.on")) return;
      const ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
      reload().catch(() => {});
    } catch {}
  }, 5000);

  window.addEventListener("load", () => {
    try {
      // 首屏不要先用原型里的示例任务画一遍 —— 那会闪出「有机化学作业」这些假任务，
      // 等 reload 拿到真数据才换成真的。这里只定视图，等数据到了由 reload 触发第一次 paint。
      const hv = location.hash.replace(/^#\/?/, "") || "today";
      if (VIEWS.includes(hv) && hv !== "settings") S.view = hv;
      else applyHash();
      patchApi();
      const live = $("#liveBtn");
      // 顶栏胶囊不再演示三态循环：点它直接到设置里的剪贴板开关
      if (live)
        live.onclick = () => {
          openSet();
          const tab = document.querySelector('#setModal .tabs [data-s="cap"]');
          if (tab) tab.click();
        };
      const trig = $$(".sr-trigger");
      if (trig[0]) trig[0].textContent = "每日盘点";
      if (trig[1]) trig[1].textContent = "温和提醒";
      reload().catch((e) => {
        S.health = "bad";
        paintRail();
        toast("读不到任务：" + e.message);
        // 读不到也要把首屏遮罩揭开，否则永远停在「正在读任务…」
        try {
          document.body.classList.add("ddg-ready");
        } catch {}
      });
      // 兜底：后端卡死时最多挡 5 秒
      setTimeout(() => {
        try {
          document.body.classList.add("ddg-ready");
        } catch {}
      }, 5000);
      // 启动时同步一次真实的监听状态（capture / running / queued），顶栏与设置页都靠它
      if (typeof paintCapSetting === "function") paintCapSetting();
    } catch (e) {
      console.error("[v4 boot]", e);
    }
  });
})();
