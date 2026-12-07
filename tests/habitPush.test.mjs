import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const files = [
  '20261104000000_create_habit_tracker_tables.sql',
  '20261104001000_habit_tracker_integrity.sql',
  '20261104002000_habit_tracker_runtime_validation.sql',
  '20261208010000_habit_web_push_reminders.sql',
];
const migrations = await Promise.all(files.map((x) => readFile(new URL('../supabase/migrations/' + x, import.meta.url), 'utf8')));
const db = new PGlite();
const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const endpoint = 'https://web.push.apple.com/AABBCCDDEEFF0123456789abcdefghijklmnopqrstuvwxyz';

async function asUser(id, callback) {
  await db.exec('RESET ROLE');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec('SET ROLE authenticated');
  try { return await callback(); }
  finally {
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}
async function asService(callback) {
  await db.exec('RESET ROLE');
  await db.exec('SET ROLE service_role');
  try { return await callback(); }
  finally { await db.exec('RESET ROLE'); }
}
await db.exec([
  'create role authenticated nologin;',
  'create role anon nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create table auth.users (id uuid primary key);',
  "insert into auth.users (id) values ('" + userA + "'), ('" + userB + "');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;",
  'grant usage on schema auth to authenticated, anon;',
  'grant execute on function auth.uid() to authenticated, anon;',
].join('\n'));
for (const migration of migrations) await db.exec(migration);
await db.exec([
  'grant usage on schema public to authenticated, service_role;',
  'grant select, insert, update, delete on public.habits, public.habit_schedule_periods, public.habit_logs, public.habit_reminders, public.habit_push_subscriptions to authenticated;',
  'grant select, update, delete on public.habit_push_deliveries to service_role;',
].join('\n'));

const dateQuery = await db.query("select (now() at time zone 'Asia/Tokyo')::date::text as date");
const today = dateQuery.rows[0].date;
const dueTime = today + 'T11:05:00Z'; // 20:05 Asia/Tokyo

test('new push tables have RLS and claim RPC is restricted to service_role', async () => {
  const result = await db.query("select relname, relrowsecurity from pg_class where relname in ('habit_reminders','habit_push_subscriptions','habit_push_deliveries')");
  assert.equal(result.rowCount, 3);
  assert.ok(result.rows.every((x) => x.relrowsecurity));
  const permission = await db.query("select has_function_privilege('authenticated', 'public.claim_due_habit_push(timestamptz)', 'EXECUTE') as allowed");
  assert.equal(permission.rows[0].allowed, false);
});

test('push reminder starts disabled at 20:00 and is user-isolated', async () => {
  await asUser(userA, async () => {
    await db.query("insert into public.habits (id,user_id,name,start_date) values ('h1',$1::uuid,'Read',$2::date)", [userA, today]);
    await db.query("insert into public.habit_schedule_periods (id,habit_id,user_id,effective_from,weekdays) values ('p1','h1',$1::uuid,$2::date,array[1,2,3,4,5,6,7])", [userA, today]);
    await db.query("insert into public.habit_reminders (habit_id,user_id) values ('h1',$1::uuid)", [userA]);
    const result = await db.query("select enabled,remind_at::text as time from public.habit_reminders where habit_id='h1'");
    assert.deepEqual(result.rows[0], { enabled: false, time: '20:00:00' });
  });
  await asUser(userB, async () => {
    assert.equal((await db.query("select * from public.habit_reminders")).rowCount, 0);
    await assert.rejects(db.query("insert into public.habit_reminders (habit_id,user_id) values ('h1',$1::uuid)", [userB]));
  });
});

test('register RPC validates push domains and rebinds a device after account change', async () => {
  await asUser(userA, () => db.query('select public.register_habit_push_subscription($1,$2,$3)', [endpoint, 'A'.repeat(87), 'B'.repeat(22)]));
  await asUser(userB, async () => {
    assert.equal((await db.query('select * from public.habit_push_subscriptions')).rowCount, 0);
    await assert.rejects(db.query('select public.register_habit_push_subscription($1,$2,$3)', ['https://example.com/attack', 'A'.repeat(87), 'B'.repeat(22)]), /Unsupported push service endpoint/);
    await db.query('select public.register_habit_push_subscription($1,$2,$3)', [endpoint, 'A'.repeat(87), 'B'.repeat(22)]);
  });
  assert.equal((await asUser(userA, () => db.query('select * from public.habit_push_subscriptions'))).rowCount, 0);
  await asUser(userA, () => db.query('select public.register_habit_push_subscription($1,$2,$3)', [endpoint, 'A'.repeat(87), 'B'.repeat(22)]));
});

test('only due, incomplete scheduled Habits are claimed once per local date', async () => {
  await asUser(userA, () => db.query("update public.habit_reminders set enabled=true where habit_id='h1'"));
  const result = await asService(() => db.query('select * from public.claim_due_habit_push($1::timestamptz)', [dueTime]));
  assert.equal(result.rowCount, 1);
  assert.equal(result.rows[0].habit_id, 'h1');
  assert.equal(new Date(result.rows[0].local_date).toISOString().slice(0, 10), today);
  assert.equal((await asService(() => db.query('select * from public.claim_due_habit_push($1::timestamptz)', [dueTime]))).rowCount, 0);
  assert.equal((await asService(() => db.query('select * from public.claim_due_habit_push($1::timestamptz)', [today + 'T10:45:00Z']))).rowCount, 0);
  await asService(() => db.query("update public.habit_push_deliveries set status='sent' where habit_id='h1'"));
  assert.equal((await asService(() => db.query('select * from public.claim_due_habit_push($1::timestamptz)', [dueTime]))).rowCount, 0);
});


test('completed, paused and off-schedule Habits never trigger pushes', async () => {
  const iso = ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
  const wrongDay = (iso % 7) + 1;
  for (const id of ['completed', 'paused', 'off-day']) {
    await asUser(userA, async () => {
      await db.query(
        'insert into public.habits (id,user_id,name,start_date,status) values ($1,$2::uuid,$3,$4::date,$5)',
        [id, userA, id, today, id === 'paused' ? 'paused' : 'active'],
      );
      await db.query(
        'insert into public.habit_schedule_periods (id,habit_id,user_id,effective_from,weekdays) values ($1,$2,$3::uuid,$4::date,$5::integer[])',
        ['period-' + id, id, userA, today, id === 'off-day' ? [wrongDay] : [iso]],
      );
      await db.query(
        'insert into public.habit_reminders (habit_id,user_id,enabled) values ($1,$2::uuid,true)',
        [id, userA],
      );
    });
  }
  await asUser(userA, () => db.query(
    'insert into public.habit_logs (id,habit_id,user_id,checkin_date) values ($1,$2,$3::uuid,$4::date)',
    ['completed-log', 'completed', userA, today],
  ));
  const result = await asService(() => db.query(
    'select * from public.claim_due_habit_push($1::timestamptz)', [dueTime],
  ));
  assert.equal(result.rowCount, 0, 'no notification after check-in, while paused, or off-schedule');
});

test('server sender enforces cron secret and does not return VAPID private key', async () => {
  const [dispatch, config, sw, settings, detail] = await Promise.all([
    readFile(new URL('../supabase/functions/habit-push-dispatch/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/functions/habit-push-config/index.ts', import.meta.url), 'utf8'),
    readFile(new URL('../public/sw.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/PushSettings.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HabitReminderSettings.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(dispatch, /HABIT_PUSH_CRON_SECRET/);
  assert.match(dispatch, /claim_due_habit_push/);
  assert.match(dispatch, /sendNotification/);
  assert.match(config, /VAPID_PUBLIC_KEY/);
  assert.doesNotMatch(config, /VAPID_PRIVATE_KEY/);
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(settings, /enablePushOnDevice/);
  assert.match(detail, /saveHabitReminder/);
});
test.after(async () => { await db.close(); });
