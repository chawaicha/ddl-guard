-- DDL Guard · 补齐任务库缺失字段
-- 用途：让「已完成」视图有完成时间、让每日任务和拆解功能在云端可用
-- 幂等：每条都是 if not exists，重复执行不会报错、不会动数据
-- 执行：Supabase Dashboard → SQL Editor → 整段粘贴 → Run

alter table public.tasks add column if not exists done_at      timestamptz;
alter table public.tasks add column if not exists parent_id    uuid;
alter table public.tasks add column if not exists steps        jsonb;
alter table public.tasks add column if not exists repeat       text;
alter table public.tasks add column if not exists streak       int not null default 0;
alter table public.tasks add column if not exists last_done_at timestamptz;
-- 来源标签（面板上的「📍微信 · 20:14」）。这两列原先只在线上手工加过，
-- 用 schema.sql 建的新库没有 → 代码 hasSourceCols() 检测不到就静默降级，标签凭空消失。
alter table public.tasks add column if not exists source_app    text;
alter table public.tasks add column if not exists source_window text;

create index if not exists tasks_done_idx   on public.tasks (status, done_at desc nulls last);
create index if not exists tasks_parent_idx on public.tasks (parent_id);

-- 让 PostgREST 立刻刷新表结构缓存，否则新列要等一会儿才认
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------
-- 可选：给历史已完成记录补一个近似的完成时间
-- 不跑也能用，只是这些老记录会显示「没有完成时间记录」并排在最后。
-- 要跑就单独选中下面这一条执行（它会修改真实数据）：
--
-- update public.tasks set done_at = updated_at where status = 'done' and done_at is null;
-- ---------------------------------------------------------------
