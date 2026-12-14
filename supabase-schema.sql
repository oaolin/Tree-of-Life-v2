-- 人生樹 v3：每位 Auth 使用者一列 JSONB 快照。
-- 在 Supabase Dashboard → SQL Editor 執行；可重複執行。
create table if not exists public.renshu_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{"version":3,"people":[],"interactions":[],"settings":{"quietDays":45},"tombstones":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint renshu_snapshots_payload_is_object check (jsonb_typeof(payload) = 'object')
);

alter table public.renshu_snapshots
  add column if not exists payload jsonb not null default '{"version":3,"people":[],"interactions":[],"settings":{"quietDays":45},"tombstones":[]}'::jsonb;
alter table public.renshu_snapshots
  add column if not exists updated_at timestamptz not null default now();
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'renshu_snapshots_payload_is_object'
      and conrelid = 'public.renshu_snapshots'::regclass
  ) then
    alter table public.renshu_snapshots
      add constraint renshu_snapshots_payload_is_object
      check (jsonb_typeof(payload) = 'object');
  end if;
end $$;
alter table public.renshu_snapshots enable row level security;

-- 移除舊版與本版政策，再以同一組名稱建立，確保腳本可重跑。
drop policy if exists "Users can read their own 人生樹資料" on public.renshu_snapshots;
drop policy if exists "Users can create their own 人生樹資料" on public.renshu_snapshots;
drop policy if exists "Users can update their own 人生樹資料" on public.renshu_snapshots;
drop policy if exists renshu_snapshots_select_own on public.renshu_snapshots;
drop policy if exists renshu_snapshots_insert_own on public.renshu_snapshots;
drop policy if exists renshu_snapshots_update_own on public.renshu_snapshots;

create policy renshu_snapshots_select_own
  on public.renshu_snapshots for select to authenticated
  using ((select auth.uid()) = user_id);
create policy renshu_snapshots_insert_own
  on public.renshu_snapshots for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy renshu_snapshots_update_own
  on public.renshu_snapshots for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on table public.renshu_snapshots from public, anon;
grant select, insert, update on table public.renshu_snapshots to authenticated;
