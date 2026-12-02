-- ============================================================
-- 极简 AI 信息防漏管家 · 表结构 v2
-- 用法：Supabase Dashboard -> SQL Editor -> New query -> 整段粘贴 -> Run
-- 可重复执行，不会丢数据；如果之前建过旧表，会自动补齐字段。
-- ============================================================

create extension if not exists pgcrypto;

create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),

  -- 抽取结果
  title         text not null,                 -- 任务名，动词开头，≤20 字
  action        text,                          -- 具体要做什么、交到哪里
  due_text      text,                          -- 原文时间短语，如「本周五17:00前」，留痕用
  due_at        timestamptz,                   -- 解析出的绝对截止时间，可为空
  confidence    real not null default 0.5,     -- 模型把握度 0~1

  -- 提醒计划：[{kind,label,at,sent}, ...] 一个任务多个提醒节点
  remind_plan   jsonb not null default '[]'::jsonb,

  -- 溯源与去重
  source_text   text,                          -- 用户复制的原文
  source_hash   text,                          -- sha256(原文 + 标题)，防重复入库
  source_app    text,                          -- 来源应用，如「微信」
  source_window text,                          -- 来源窗口标题，面板上那个「📍微信 · 20:14」靠它

  -- 状态机：pending -> done / snoozed / dropped
  status        text not null default 'pending',
  snooze_count  int  not null default 0,       -- 点了几次「再拖一会儿」
  done_at       timestamptz,                   -- 完成时刻，「已完成」视图按它倒序

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------- 兼容旧版表（deadline / raw_text / remind_at 那一版）----------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'tasks' and column_name = 'deadline') then
    execute 'update public.tasks set due_at = coalesce(due_at, deadline)';
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'tasks' and column_name = 'deadline_text') then
    execute 'update public.tasks set due_text = coalesce(due_text, deadline_text)';
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'tasks' and column_name = 'raw_text') then
    execute 'update public.tasks set source_text = coalesce(source_text, raw_text)';
  end if;

  -- 旧状态值统一成新状态机
  execute 'update public.tasks set status = ''pending'' where status in (''todo'', ''doing'', ''expired'')';
end $$;

-- ---------- 补齐缺失字段（新老表都能跑）----------
alter table public.tasks add column if not exists action       text;
alter table public.tasks add column if not exists due_text     text;
alter table public.tasks add column if not exists due_at       timestamptz;
alter table public.tasks add column if not exists confidence   real not null default 0.5;
alter table public.tasks add column if not exists remind_plan  jsonb not null default '[]'::jsonb;
alter table public.tasks add column if not exists source_text  text;
alter table public.tasks add column if not exists source_hash  text;
-- 来源标签（面板上的「📍微信 · 20:14」）。少了这两列，代码检测不到只会静默降级：
-- 不报错，标签凭空消失。所以必须和代码里的 hasSourceCols() 对齐，改一边就得改另一边。
alter table public.tasks add column if not exists source_app    text;
alter table public.tasks add column if not exists source_window text;
alter table public.tasks add column if not exists snooze_count int not null default 0;
alter table public.tasks add column if not exists done_at      timestamptz;

-- ---------- 子任务 / 拆解 / 每日任务 / 完成时间（线上早已加过，这里补回来，别再漂移）----------
alter table public.tasks add column if not exists parent_id    uuid;      -- 指向父任务，两级结构
alter table public.tasks add column if not exists steps        jsonb;     -- 「AI 帮我开个头」的结果
alter table public.tasks add column if not exists repeat       text;      -- daily / weekly，每日任务
alter table public.tasks add column if not exists streak       int not null default 0;
alter table public.tasks add column if not exists last_done_at timestamptz;

alter table public.tasks alter column status set default 'pending';

-- 状态取值约束（先删旧的再加，避免旧版 todo/doing 卡住）
alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('pending', 'done', 'snoozed', 'dropped'));

-- ---------- 索引 ----------
-- 提醒引擎：扫「还没完成、且快到点」的任务
create index if not exists tasks_due_idx on public.tasks (status, due_at);
-- 已完成视图：按完成时间倒序取最近 50 条
create index if not exists tasks_done_idx on public.tasks (status, done_at desc nulls last);
-- 父卡展开子任务
create index if not exists tasks_parent_idx on public.tasks (parent_id);
-- 去重：同一条消息里的同一个任务只进一次
create unique index if not exists tasks_source_hash_uidx on public.tasks (source_hash);

-- ---------- 更新时间戳 ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists tasks_touch_updated_at on public.tasks;
create trigger tasks_touch_updated_at
  before update on public.tasks
  for each row execute function public.touch_updated_at();

-- ---------- 权限 ----------
-- RLS 开启但不加 policy：anon / publishable key 完全读不到数据。
-- 本机的 secret key / service_role 会绕过 RLS，用于开发与演示。
alter table public.tasks enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on public.tasks to service_role;
grant select, insert, update, delete on public.tasks to authenticated;
grant select on public.tasks to anon;

comment on column public.tasks.remind_plan is '多段提醒计划，每项 {kind,label,at,sent}';
comment on column public.tasks.source_hash  is 'sha256(去空白原文 + 标题)，唯一索引用于去重';
