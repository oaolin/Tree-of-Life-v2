-- 人生樹 V1.6：私人活動提醒與 Web Push
-- 在 Supabase Dashboard → SQL Editor 以專案管理者執行一次。
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.life_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  starts_at timestamptz not null,
  participant_ids text[] not null default '{}',
  participant_names jsonb not null default '[]'::jsonb check (jsonb_typeof(participant_names) = 'array'),
  location text not null default '' check (char_length(location) <= 300),
  notes text not null default '' check (char_length(notes) <= 4000),
  remind_previous_day boolean not null default true,
  remind_at boolean not null default true,
  remind_at_time timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled','cancelled','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists life_events_owner_start_idx on public.life_events(owner_id, starts_at);
alter table public.life_events add column if not exists remind_at_time timestamptz;
alter table public.life_events enable row level security;
drop policy if exists life_events_select_own on public.life_events;
drop policy if exists life_events_insert_own on public.life_events;
drop policy if exists life_events_update_own on public.life_events;
drop policy if exists life_events_delete_own on public.life_events;
create policy life_events_select_own on public.life_events for select to authenticated using ((select auth.uid()) = owner_id);
create policy life_events_insert_own on public.life_events for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy life_events_update_own on public.life_events for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy life_events_delete_own on public.life_events for delete to authenticated using ((select auth.uid()) = owner_id);
revoke all on public.life_events from public, anon;
grant select, insert, update, delete on public.life_events to authenticated;

-- Push endpoints are capability URLs: never expose this table to browser roles.
create table if not exists public.life_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists life_push_subscriptions_user_idx on public.life_push_subscriptions(user_id);
alter table public.life_push_subscriptions enable row level security;
revoke all on public.life_push_subscriptions from public, anon, authenticated;

create table if not exists public.life_event_reminders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.life_events(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('previous_day','at_time')),
  send_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
  attempt_count integer not null default 0,
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  unique(event_id, kind)
);
create index if not exists life_event_reminders_due_idx on public.life_event_reminders(status, send_at) where status in ('pending','processing');
alter table public.life_event_reminders enable row level security;
revoke all on public.life_event_reminders from public, anon, authenticated;

create or replace function public.sync_life_event_reminders()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    update public.life_event_reminders
       set status = 'cancelled', last_error = 'Event edited or cancelled'
     where event_id = new.id and status in ('pending','processing','failed');
  end if;
  if new.status = 'scheduled' and new.starts_at > now() then
    if new.remind_previous_day and new.starts_at - interval '24 hours' > now() then
      insert into public.life_event_reminders(event_id, owner_id, kind, send_at)
      values (new.id, new.owner_id, 'previous_day', new.starts_at - interval '24 hours')
      on conflict (event_id, kind) do update set owner_id = excluded.owner_id, send_at = excluded.send_at, status = 'pending', attempt_count = 0, locked_at = null, sent_at = null, last_error = '' where life_event_reminders.status <> 'sent';
    end if;
    if new.remind_at and coalesce(new.remind_at_time, new.starts_at) > now() then
      insert into public.life_event_reminders(event_id, owner_id, kind, send_at)
      values (new.id, new.owner_id, 'at_time', coalesce(new.remind_at_time, new.starts_at))
      on conflict (event_id, kind) do update set owner_id = excluded.owner_id, send_at = excluded.send_at, status = 'pending', attempt_count = 0, locked_at = null, sent_at = null, last_error = '' where life_event_reminders.status <> 'sent';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.sync_life_event_reminders() from public, anon, authenticated;
drop trigger if exists life_events_schedule_reminders on public.life_events;
create trigger life_events_schedule_reminders before insert or update of starts_at, remind_previous_day, remind_at, remind_at_time, status on public.life_events for each row execute function public.sync_life_event_reminders();

-- Atomically claim work to avoid duplicate dispatch when scheduled invocations overlap.
create or replace function public.claim_life_event_reminders(p_limit integer default 50)
returns table(id uuid, event_id uuid, owner_id uuid, kind text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  with due as (
    select r.id from public.life_event_reminders r
    where (r.status = 'pending' and r.send_at <= now() and r.attempt_count < 3)
       or (r.status = 'processing' and r.locked_at < now() - interval '10 minutes' and r.attempt_count < 3)
    order by r.send_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  )
  update public.life_event_reminders r
     set status = 'processing', locked_at = now(), attempt_count = r.attempt_count + 1
    from due where r.id = due.id
  returning r.id, r.event_id, r.owner_id, r.kind;
end;
$$;

create or replace function public.finish_life_event_reminder(p_id uuid, p_delivered boolean, p_error text default '')
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.life_event_reminders
     set status = case when p_delivered then 'sent' when attempt_count >= 3 then 'failed' else 'pending' end,
         sent_at = case when p_delivered then now() else null end,
         locked_at = null,
         last_error = left(coalesce(p_error, ''), 500)
   where id = p_id and status = 'processing';
$$;
revoke all on function public.claim_life_event_reminders(integer) from public, anon, authenticated;
revoke all on function public.finish_life_event_reminder(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_life_event_reminders(integer) to service_role;
grant execute on function public.finish_life_event_reminder(uuid, boolean, text) to service_role;

-- Remove expired/old reminder jobs; run daily.
select cron.schedule('life-tree-clean-reminders', '17 3 * * *', $$
  delete from public.life_event_reminders where status in ('sent','failed','cancelled') and created_at < now() - interval '90 days';
$$)
where not exists (select 1 from cron.job where jobname = 'life-tree-clean-reminders');
