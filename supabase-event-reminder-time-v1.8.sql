-- 人生樹 V1.8：活動提醒可設定獨立日期與時間。
-- 在既有 Supabase 專案的 SQL Editor 執行一次；不讀寫或更動 Push secrets。
alter table public.life_events
  add column if not exists remind_at_time timestamptz;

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
      on conflict (event_id, kind) do update
        set owner_id = excluded.owner_id, send_at = excluded.send_at, status = 'pending',
            attempt_count = 0, locked_at = null, sent_at = null, last_error = ''
        where life_event_reminders.status <> 'sent';
    end if;

    if new.remind_at and coalesce(new.remind_at_time, new.starts_at) > now() then
      insert into public.life_event_reminders(event_id, owner_id, kind, send_at)
      values (new.id, new.owner_id, 'at_time', coalesce(new.remind_at_time, new.starts_at))
      on conflict (event_id, kind) do update
        set owner_id = excluded.owner_id, send_at = excluded.send_at, status = 'pending',
            attempt_count = 0, locked_at = null, sent_at = null, last_error = ''
        where life_event_reminders.status <> 'sent';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.sync_life_event_reminders() from public, anon, authenticated;
drop trigger if exists life_events_schedule_reminders on public.life_events;
create trigger life_events_schedule_reminders
  before insert or update of starts_at, remind_previous_day, remind_at, remind_at_time, status
  on public.life_events
  for each row execute function public.sync_life_event_reminders();
