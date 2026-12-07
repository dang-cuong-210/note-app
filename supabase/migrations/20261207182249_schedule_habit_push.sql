-- Cron sends a signed scheduled tick to the private Edge dispatcher every minute.
-- The token is never embedded in cron.job text nor exposed via the Data API.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create or replace function private.dispatch_habit_push_tick()
returns void language plpgsql security definer set search_path = ''
as $function$
declare tick_token text;
begin
  select cron_token into tick_token from public.habit_push_server_config where id = 1;
  if tick_token is null then raise exception 'Habit push cron token is missing'; end if;
  perform net.http_post(
    url := 'https://boagjhxzvmfuhwamgmzi.supabase.co/functions/v1/habit-push-dispatch',
    headers := jsonb_build_object(
      'content-type','application/json',
      'x-habit-cron-token',tick_token
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 12000
  );
end;
$function$;
revoke all on function private.dispatch_habit_push_tick() from public, anon, authenticated;
select cron.schedule(
  'tanooki-habit-push-minute',
  '* * * * *',
  'select private.dispatch_habit_push_tick();'
);
