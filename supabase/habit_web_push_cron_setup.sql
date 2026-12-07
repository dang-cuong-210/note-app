-- TANOOKI WEB PUSH: RUN ONLY AFTER (1) migrations are applied,
-- (2) Edge Functions are deployed, (3) the matching Vault secrets exist.
--
-- First enable extensions pg_cron, pg_net and Supabase Vault in the dashboard.
-- Create TWO Vault secrets in SQL Editor / Dashboard:
--   tanooki_push_project_url = https://<PROJECT_REF>.supabase.co
--   tanooki_push_dispatch_secret = SAME random value as HABIT_PUSH_CRON_SECRET
--
-- NEVER paste the secret into GitHub, Vercel client env, or this file.
-- The actual secret is looked up at execution time by a database job.

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'tanooki_push_project_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'tanooki_push_dispatch_secret') then
    raise exception 'First create both Tanooki push Vault secrets; cron job not installed.';
  end if;
end $$;

select cron.schedule(
  'tanooki_habit_push_every_five_minutes',
  '*/5 * * * *',
  $job$
  select net.http_post(
    url := (
      select decrypted_secret from vault.decrypted_secrets
      where name = 'tanooki_push_project_url' limit 1
    ) || '/functions/v1/habit-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'tanooki_push_dispatch_secret' limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $job$
);

-- Verify: select jobid, jobname, schedule, active from cron.job
-- where jobname = 'tanooki_habit_push_every_five_minutes';
-- Disable: select cron.unschedule('tanooki_habit_push_every_five_minutes');
