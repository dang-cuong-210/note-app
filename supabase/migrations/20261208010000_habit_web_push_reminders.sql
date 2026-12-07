-- Habit Web Push reminders v1. Isolated from Notes and historical Habit tables.
-- Apply only after Habit Tracker migrations 20261104000000..20261104002000.

create table public.habit_reminders (
  habit_id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  remind_at time without time zone not null default time '20:00',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (habit_id, user_id) references public.habits(id, user_id) on delete cascade
);
create index habit_reminders_user_idx on public.habit_reminders(user_id);
alter table public.habit_reminders enable row level security;

create policy habit_reminders_select on public.habit_reminders
  for select to authenticated using (user_id = (select auth.uid()));
create policy habit_reminders_insert on public.habit_reminders
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy habit_reminders_update on public.habit_reminders
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy habit_reminders_delete on public.habit_reminders
  for delete to authenticated using (user_id = (select auth.uid()));

-- Endpoint and cryptographic keys are credentials. The client cannot write
-- them to arbitrary endpoints: registration is restricted to this RPC.
create table public.habit_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 30 and 2048),
  p256dh text not null check (length(p256dh) between 40 and 256),
  auth_key text not null check (length(auth_key) between 10 and 256),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index habit_push_subscriptions_user_idx on public.habit_push_subscriptions(user_id);
alter table public.habit_push_subscriptions enable row level security;
create policy habit_push_subscriptions_select on public.habit_push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy habit_push_subscriptions_delete on public.habit_push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- A push endpoint can only be registered after the browser created the
-- subscription. Reassign a reused device endpoint to the current account to
-- avoid notifications continuing for a previously signed-in account.
create function public.register_habit_push_subscription(
  p_endpoint text, p_p256dh text, p_auth_key text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_host text;
begin
  if v_user is null then raise exception 'Sign in before registering push'; end if;
  v_host := lower(substring(p_endpoint from '^https://([^/:?#]+)'));
  -- Push service allowlist to prevent server-side request forgery (SSRF).
  if v_host is null or not (
    v_host in ('web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com')
    or v_host ~ '^[a-z0-9-]+[.]notify[.]windows[.]com$'
  ) then raise exception 'Unsupported push service endpoint'; end if;
  if length(p_endpoint) not between 30 and 2048
    or length(p_p256dh) not between 40 and 256
    or length(p_auth_key) not between 10 and 256
    or p_p256dh !~ '^[A-Za-z0-9_-]+$'
    or p_auth_key !~ '^[A-Za-z0-9_-]+$'
  then raise exception 'Invalid push subscription'; end if;

  insert into public.habit_push_subscriptions (user_id, endpoint, p256dh, auth_key)
  values (v_user, p_endpoint, p_p256dh, p_auth_key)
  on conflict (endpoint) do update set
    user_id = excluded.user_id,
    p256dh = excluded.p256dh,
    auth_key = excluded.auth_key,
    updated_at = now();
end $$;
revoke all on function public.register_habit_push_subscription(text, text, text) from public;
grant execute on function public.register_habit_push_subscription(text, text, text) to authenticated;

-- One delivery per device, habit and local date. Claims are atomic even if
-- cron invokes the sender concurrently. A failed push can retry up to 3 times.
create table public.habit_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id text not null references public.habit_reminders(habit_id) on delete cascade,
  subscription_id uuid not null references public.habit_push_subscriptions(id) on delete cascade,
  local_date date not null,
  status text not null default 'claimed'
    check (status in ('claimed', 'sent', 'failed', 'skipped')),
  attempts integer not null default 1 check (attempts between 1 and 3),
  claimed_at timestamptz not null default now(),
  completed_at timestamptz,
  last_error text,
  unique (habit_id, subscription_id, local_date)
);
create index habit_push_deliveries_user_date_idx on public.habit_push_deliveries(user_id, local_date desc);
alter table public.habit_push_deliveries enable row level security;
-- No browser policies: only service_role can read and update delivery records.

create function public.claim_due_habit_push(p_now timestamptz default now())
returns table (
  delivery_id uuid,
  subscription_id uuid,
  endpoint text,
  p256dh text,
  auth_key text,
  habit_id text,
  habit_name text,
  local_date date
)
language plpgsql security definer set search_path = ''
as $$
begin
  return query
    with due as materialized (
      select r.user_id, r.habit_id, h.name as habit_name,
             s.id as subscription_id, s.endpoint, s.p256dh, s.auth_key,
             (p_now at time zone h.timezone)::date as local_date
      from public.habit_reminders r
      join public.habits h on h.id = r.habit_id and h.user_id = r.user_id
      join public.habit_push_subscriptions s on s.user_id = r.user_id
      where r.enabled and h.status = 'active'
        and h.start_date <= (p_now at time zone h.timezone)::date
        -- Only the 30-minute window following the user's chosen local time.
        and (p_now at time zone h.timezone)
              >= ((p_now at time zone h.timezone)::date + r.remind_at)
        and (p_now at time zone h.timezone)
              < ((p_now at time zone h.timezone)::date + r.remind_at + interval '30 minutes')
        and exists (
          select 1 from public.habit_schedule_periods p
          where p.habit_id = h.id and p.user_id = h.user_id
            and p.effective_from <= (p_now at time zone h.timezone)::date
            and (p.effective_until is null or p.effective_until >= (p_now at time zone h.timezone)::date)
            and not p.is_paused
            and extract(isodow from (p_now at time zone h.timezone)::date)::integer = any(p.weekdays)
        )
        and not exists (
          select 1 from public.habit_logs l
          where l.habit_id = h.id and l.user_id = h.user_id
            and l.checkin_date = (p_now at time zone h.timezone)::date
        )
      order by r.habit_id, s.id
      limit 100
    ), claimed as (
      insert into public.habit_push_deliveries as existing_delivery
        (user_id, habit_id, subscription_id, local_date, status, attempts, claimed_at)
      select d.user_id, d.habit_id, d.subscription_id, d.local_date, 'claimed', 1, p_now
      from due d
      on conflict on constraint habit_push_deliveries_habit_id_subscription_id_local_date_key do update
      set attempts = existing_delivery.attempts + 1,
          claimed_at = p_now, status = 'claimed', last_error = null
      where existing_delivery.status = 'failed'
        and existing_delivery.attempts < 3
        and existing_delivery.claimed_at <= p_now - interval '2 minutes'
      returning existing_delivery.id, existing_delivery.habit_id,
                existing_delivery.subscription_id, existing_delivery.local_date
    )
    select c.id, d.subscription_id, d.endpoint, d.p256dh, d.auth_key,
           d.habit_id, d.habit_name, d.local_date
    from claimed c
    join due d on d.habit_id = c.habit_id and d.subscription_id = c.subscription_id
      and d.local_date = c.local_date;
end $$;
revoke all on function public.claim_due_habit_push(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_habit_push(timestamptz) to service_role;
