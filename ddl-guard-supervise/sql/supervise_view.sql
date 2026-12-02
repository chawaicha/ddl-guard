-- 监督页只读视图
-- 用法：在 Supabase Dashboard → SQL Editor 里整段粘贴执行，可以重复执行。
--
-- 为什么要这么写：
--   1. 网页是公开的，里面只能有 anon key。anon key 一旦暴露，等价于「任何人都能连你的库」。
--   2. 所以必须给 tasks 表上锁（RLS），并且不给任何 select 策略 —— 这样 anon 读不到任何一行。
--   3. 唯一的出口就是这个函数：按 token 取一条，返回最少字段，别的什么都拿不到。
--   4. 函数是 security definer，以创建者权限运行，所以能绕过 RLS 查库。
--   5. 本机脚本用的是 service_role key，不受 RLS 影响，行为不变。

-- 一、上锁。表结构不动，只是不允许匿名直读。
alter table public.tasks enable row level security;

-- 二、只读视图函数
create or replace function public.supervise_view(tok text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with hit as (
    select t.*
    from public.tasks t
    where t.status is distinct from 'dropped'
      and jsonb_typeof(coalesce(t.remind_plan, '[]'::jsonb)) = 'array'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(t.remind_plan, '[]'::jsonb)) e
        where e->>'kind' = 'supervise'
          and e->>'token' = tok
      )
    limit 1
  )
  select jsonb_build_object(
    'title',      h.title,
    'due_at',     h.due_at,
    'status',     h.status,
    'parent_id',  h.parent_id,
    'name',       (
      select e->>'name'
      from jsonb_array_elements(coalesce(h.remind_plan, '[]'::jsonb)) e
      where e->>'kind' = 'supervise' and e->>'token' = tok
      limit 1
    ),
    'kids_total', (
      select count(*) from public.tasks k
      where k.parent_id = h.id and k.status is distinct from 'dropped'
    ),
    'kids_done',  (
      select count(*) from public.tasks k
      where k.parent_id = h.id and k.status = 'done'
    )
  )
  from hit h;
$$;

-- 三、只给匿名调用权，不给 public（避免 inherits 到别的角色）
revoke all on function public.supervise_view(text) from public;
grant execute on function public.supervise_view(text) to anon;

-- 四、自检：能看到 rls 是不是开着
-- select relrowsecurity from pg_class where relname = 'tasks';
