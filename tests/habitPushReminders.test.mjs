import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getPushReminderIntent } from '../src/features/habits/pushNavigation.js';

const get = (name) => readFile(new URL(name, import.meta.url), 'utf8');

test('only explicit, validated habit reminder deep links open Habit Detail', () => {
  assert.deepEqual(getPushReminderIntent('?habitReminder=1&habitId=abcd-1234'), { habitId: 'abcd-1234' });
  assert.deepEqual(getPushReminderIntent('?habitReminder=1&habitId=x_y'), { habitId: 'x_y' });
  assert.deepEqual(getPushReminderIntent('?habitReminder=1&habitId=../settings'), { habitId: null });
  assert.deepEqual(getPushReminderIntent('?habitReminder=1&habitId=%3Cscript%3E'), { habitId: null });
  assert.equal(getPushReminderIntent('?habitId=abcd-1234'), null);
  assert.equal(getPushReminderIntent('?habitReminder=0&habitId=abcd-1234'), null);
});

test('client permission requests only happen on explicit opt-in and never reveal private VAPID key', async () => {
  const [client, device, auth, settings] = await Promise.all([
    get('../src/features/habits/pushReminders.ts'),
    get('../src/components/HabitPushDeviceSettings.tsx'),
    get('../src/components/AuthProvider.tsx'),
    get('../src/components/SettingsView.tsx'),
  ]);
  assert.match(client, /Notification\.requestPermission\(\)/);
  assert.match(client, /register_habit_push_subscription/);
  assert.match(client, /get_habit_push_public_key/);
  assert.match(client, /getPushSupport\(\)/);
  assert.match(client, /display-mode: standalone/);
  assert.doesNotMatch(client, /vapid_private_key|cron_token|SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(device, /onClick=\{\(\) => \{ void \(status\?\.active \? disable\(\) : enable\(\)\); \}\}/);
  assert.match(settings, /<HabitPushDeviceSettings userId=\{userId\} \/>/);
  assert.match(auth, /cleanupPushOnSignOut\(user\.id\)/);
});

test('Habit Detail saves opt-in reminders, defaults to 20:00 and honours inactive status', async () => {
  const [component, detail] = await Promise.all([
    get('../src/components/HabitReminderSettings.tsx'),
    get('../src/components/HabitDetail.tsx'),
  ]);
  assert.match(component, /reminder_time: selectedTime \+ ':00'/);
  assert.match(component, /enabled: false, time: '20:00'/);
  assert.match(component, /habit\.status !== 'active'/);
  assert.match(component, /onConflict: 'habit_id'/);
  assert.match(detail, /<HabitReminderSettings key=\{habit\.id\} habit=\{habit\} \/>/);
});

test('push worker displays user-visible notifications and safely opens same-origin deep links', async () => {
  const sw = await get('../public/sw.js');
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /registration\.showNotification/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /target\.origin !== self\.location\.origin/);
  assert.match(sw, /clients\.openWindow\(target\.href\)/);
  assert.match(sw, /habitReminder=1/);
});

test('database enforces user isolation, server-only private keys, cron auth and one reminder per local day', async () => {
  const [migration, publicFunctions, cron, dispatcher] = await Promise.all([
    get('../supabase/migrations/20261208010000_habit_web_push.sql'),
    get('../supabase/migrations/20261208011000_habit_push_public_functions.sql'),
    get('../supabase/migrations/20261208012000_schedule_habit_push.sql'),
    get('../supabase/functions/habit-push-dispatch/index.ts'),
  ]);
  assert.match(migration, /alter table public\.habit_push_subscriptions enable row level security/i);
  assert.match(migration, /alter table public\.habit_reminders enable row level security/i);
  assert.match(migration, /primary key \(habit_id, local_date\)/i);
  assert.match(migration, /not exists \(\s*select 1 from public\.habit_logs/i);
  assert.match(migration, /revoke all on public\.habit_push_server_config from anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.claim_due_habit_push_reminders\(\) to service_role/i);
  assert.match(publicFunctions, /revoke all on function public\.get_habit_push_public_key\(\) from public, anon/i);
  assert.match(publicFunctions, /current_uid := auth\.uid\(\)/);
  assert.match(cron, /create extension if not exists pg_cron/);
  assert.match(cron, /x-habit-cron-token/);
  assert.match(cron, /'tanooki-habit-push-minute'/);
  assert.doesNotMatch(cron, /vapid_private_key/);
  assert.match(dispatcher, /safeEqual\(token, \(settings as Config\)\.cron_token\)/);
  assert.match(dispatcher, /buildPushPayload/);
  assert.match(dispatcher, /!validPushEndpoint\(sub\.endpoint\)/);
  assert.match(dispatcher, /AbortSignal\.timeout/);
  assert.match(dispatcher, /response\.status === 404 \|\| response\.status === 410/);
});
