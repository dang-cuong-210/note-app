
-- Tanooki Habit Web Push: opt-in reminder preferences and device subscriptions.
create table if not exists public.habit_reminders (
  habit_id text primary key,
  user_id uuid not null,
  enabled boolean not null default false,
  reminder_time time without time zone not null default '20:00',
  updated_at timestamptz not null default now(),
  constraint habit_reminders_habit_owner_fk foreign key (habit_id, user_id)
    references public.habits(id, user_id) on delete cascade
);
create index if not exists habit_reminders_user_id_idx on public.habit_reminders(user_id);
alter table public.habit_reminders enable row level security;
create policy habit_reminders_owner_select on public.habit_reminders for select to authenticated using ((select auth.uid()) = user_id);
create policy habit_reminders_owner_insert on public.habit_reminders for insert to authenticated with check ((select auth.uid()) = user_id);
create policy habit_reminders_owner_update on public.habit_reminders for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy habit_reminders_owner_delete on public.habit_reminders for delete to authenticated using ((select auth.uid()) = user_id);
grant select,insert,update,delete on public.habit_reminders to authenticated, service_role;

create table if not exists public.habit_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now(),
  constraint push_endpoint_len check (char_length(endpoint) between 12 and 2048 and endpoint like 'https://%'),
  constraint push_p256dh_len check (char_length(p256dh) between 20 and 500),
  constraint push_auth_len check (char_length(auth_key) between 8 and 500)
);
create index if not exists habit_push_subscriptions_user_id_idx on public.habit_push_subscriptions(user_id);
alter table public.habit_push_subscriptions enable row level security;
create policy habit_push_subscriptions_owner_select on public.habit_push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy habit_push_subscriptions_owner_insert on public.habit_push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy habit_push_subscriptions_owner_update on public.habit_push_subscriptions for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy habit_push_subscriptions_owner_delete on public.habit_push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);
grant select,insert,update,delete on public.habit_push_subscriptions to authenticated,service_role;

-- No client can read the VAPID private key, dispatch secret, or delivery tracking.
create table if not exists public.habit_push_server_config (
  id integer primary key default 1 check(id=1),
  cron_token text not null default encode(extensions.gen_random_bytes(32),'hex'),
  vapid_public_key text,
  vapid_private_key text,
  created_at timestamptz not null default now()
);
alter table public.habit_push_server_config enable row level security;
revoke all on public.habit_push_server_config from anon, authenticated;
grant select,insert,update on public.habit_push_server_config to service_role;
insert into public.habit_push_server_config (id) values (1) on conflict do nothing;

create table if not exists public.habit_push_deliveries (
  habit_id text not null,
  user_id uuid not null,
  local_date date not null,
  status text not null default 'claimed' check (status in ('claimed','sent','failed','skipped')),
  attempts integer not null default 1 check(attempts between 1 and 3),
  created_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (habit_id, local_date),
  constraint habit_push_deliveries_owner_fk foreign key (habit_id,user_id)
    references public.habits(id,user_id) on delete cascade
);
create index if not exists habit_push_deliveries_user_idx on public.habit_push_deliveries(user_id);
alter table public.habit_push_deliveries enable row level security;
revoke all on public.habit_push_deliveries from anon, authenticated;
grant select,insert,update,delete on public.habit_push_deliveries to service_role;

-- Protected privileged RPC; grant service_role only. All identifiers are schema-qualified.
create function public.claim_due_habit_push_reminders()
returns table (habit_id text, user_id uuid, habit_name text, local_date date)
language plpgsql security definer set search_path = ''
as $fn$
begin
  return query
  with due as (
    select h.id as hid, h.user_id as uid, h.name as hname,
      (now() at time zone h.timezone)::date as hdate
    from public.habits h
    join public.habit_reminders r on r.habit_id=h.id and r.user_id=h.user_id
    where h.status='active' and r.enabled
      and (now() at time zone h.timezone) >= ((now() at time zone h.timezone)::date + r.reminder_time)
      and (now() at time zone h.timezone) < ((now() at time zone h.timezone)::date + r.reminder_time + interval '10 minutes')
      and (now() at time zone h.timezone)::date >= h.start_date
      and exists (
        select 1 from public.habit_schedule_periods p
        where p.habit_id=h.id and p.user_id=h.user_id
          and p.effective_from <= (now() at time zone h.timezone)::date
          and (p.effective_until is null or p.effective_until >= (now() at time zone h.timezone)::date)
          and not p.is_paused and extract(isodow from now() at time zone h.timezone)::int=any(p.weekdays)
      )
      and not exists (
        select 1 from public.habit_logs l
        where l.habit_id=h.id and l.user_id=h.user_id
          and l.checkin_date=(now() at time zone h.timezone)::date
      )
      and exists(select 1 from public.habit_push_subscriptions s where s.user_id=h.user_id)
    order by h.id
    limit 150
  ), claims as (
    insert into public.habit_push_deliveries (habit_id,user_id,local_date,status,attempts,last_attempt_at)
    select d.hid,d.uid,d.hdate,'claimed',1,now() from due d
    on conflict (habit_id,local_date) do update
      set status='claimed',
          attempts=public.habit_push_deliveries.attempts+1,
          last_attempt_at=now()
      where public.habit_push_deliveries.status='failed'
        and public.habit_push_deliveries.attempts < 3
        and public.habit_push_deliveries.last_attempt_at < now()-interval '5 minutes'
    returning public.habit_push_deliveries.habit_id, public.habit_push_deliveries.user_id, public.habit_push_deliveries.local_date
  )
  select c.habit_id,c.user_id,d.hname,c.local_date
  from claims c join due d on d.hid=c.habit_id and d.uid=c.user_id and d.hdate=c.local_date;
end
$fn$;
revoke all on function public.claim_due_habit_push_reminders() from public, anon, authenticated;
grant execute on function public.claim_due_habit_push_reminders() to service_role;
