# Tanooki Habit Web Push — Production

## Status (December 8, 2026)

Supabase project: boagjhxzvmfuhwamgmzi. The database, habit-push-dispatch Edge Function and tanooki-habit-push-minute Cron job are installed and checked. Cron returned HTTP 200 for an empty queue (claimed: 0). **Real iPhone delivery still requires subscribing an actual device and testing a timed reminder.** Notifications are never enabled automatically.

The old alternative schema and five-minute cron were archived to docs/archive because they conflict with the live DB. Do not execute archived scripts.

## Applied production migrations

These files match the version IDs recorded in Supabase migration history:

- 20261207181931_habit_web_push.sql — habit_reminders (reminder_time, enabled=false), habit_push_subscriptions (endpoint primary key), habit_push_deliveries, private habit_push_server_config, claim_due_habit_push_reminders().
- 20261207182117_habit_push_public_functions.sql — authenticated get_habit_push_public_key() and register_habit_push_subscription(...).
- 20261207182249_schedule_habit_push.sql — pg_cron/pg_net, every-minute dispatch using private.dispatch_habit_push_tick().
- 20261207182620_habit_push_claim_fix.sql — PL/pgSQL output alias fix.
- 20261207183431_habit_push_endpoint_allowlist.sql — browser Web Push service domain allowlist.

All five migrations have already been applied to the current Supabase project. Do not reapply them manually.

Private P-256 VAPID key and the 64-character dispatch token are restricted to server-side SQL and Edge Functions. Neither belongs in client environment variables, GitHub or logs. The frontend calls the authenticated RPC get_habit_push_public_key() to receive only the public key. Authenticated row access uses owner-only RLS.

## Running services

Edge Function: habit-push-dispatch, verify_jwt=false, with a mandatory x-habit-cron-token request header authenticated against the database token. Uses an encrypted Web Push payload via a WebCrypto sender and a service-role DB client.

Cron: tanooki-habit-push-minute, running once per minute. Its request token is read from the restricted database at execution time, not embedded in the scheduled job string. The claim RPC is idempotent per habit ID and local date. It checks active habit, currently scheduled date, reminder window, missing check-in and at least one registered subscription. Failed sends may retry within configured limits.

The old habit-push-config Edge Function is unnecessary; the frontend uses get_habit_push_public_key() directly.

## iPhone setup

1. On iOS 16.4+, open https://tanooki-note.vercel.app in Safari.
2. Share → Add to Home Screen; launch Tanooki from the Home Screen icon.
3. Sign in. In Cài đặt → Thông báo thói quen, select Bật thông báo trên thiết bị này and approve the iPhone notification permission.
4. In Thói quen → Habit Detail → Nhắc nhở, select local time (default 20:00), save, then enable reminders.
5. Test on a scheduled, unchecked-in day with an upcoming reminder, even after closing the PWA. Tap the notification to open Habit Detail.

Disable notifications on the device in Settings. Sign-out unsubscribes the device on a best-effort basis. iOS network and Focus settings may delay or hide notifications.

## Production diagnostics

Run read-only queries in the Supabase SQL Editor:
- SELECT jobid,jobname,schedule,active FROM cron.job WHERE jobname='tanooki-habit-push-minute';
- SELECT status,return_message,start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
- SELECT status_code,created FROM net._http_response ORDER BY created DESC LIMIT 10;

Never query or print the contents of habit_push_server_config in logs, support messages, screenshots, or client code.

If Cron reports HTTP 200 but no iPhone notification, inspect delivery statuses, existing check-in, schedule, permissions and iPhone subscription. The system has not been proven end-to-end until a real device receives a push.
