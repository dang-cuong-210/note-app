create or replace function public.claim_due_habit_push_reminders()
returns table (habit_id text, user_id uuid, habit_name text, local_date date)
language plpgsql security definer set search_path = ''
as $fn$
#variable_conflict use_column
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
