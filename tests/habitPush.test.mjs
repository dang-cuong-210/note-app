import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { getPushReminderIntent } from '../src/features/habits/pushNavigation.js';

const db = new PGlite();
const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const endpoint = 'https://web.push.apple.com/ABC0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
await db.exec([
  'create role authenticated nologin;',
  'create role anon nologin;',
  'create role service_role nologin bypassrls;',
  'create schema auth;',
  'create schema extensions;',
  'create table auth.users (id uuid primary key);',
  "insert into auth.users (id) values ('" + userA + "'), ('" + userB + "');",
  "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
  "create function extensions.gen_random_bytes(n integer) returns bytea language sql as $$ select decode(repeat('af',n),'hex') $$;",
  'grant usage on schema auth to authenticated,anon;',
  'grant execute on function auth.uid() to authenticated,anon;',
].join('\n'));

for (const file of [
  '20261104000000_create_habit_tracker_tables.sql',
  '20261104001000_habit_tracker_integrity.sql',
  '20261104002000_habit_tracker_runtime_validation.sql',
  '20261207181931_habit_web_push.sql',
  '20261207182117_habit_push_public_functions.sql',
  '20261207182620_habit_push_claim_fix.sql',
  '20261207183431_habit_push_endpoint_allowlist.sql',
]) await db.exec(await readFile(new URL('../supabase/migrations/' + file,import.meta.url),'utf8'));
await db.exec('grant usage on schema public to authenticated,service_role;');
await db.exec('grant select,insert,update,delete on public.habits,public.habit_schedule_periods,public.habit_logs,public.habit_reminders,public.habit_push_subscriptions to authenticated;');
await db.exec('grant select,insert,update,delete on public.habit_push_deliveries to service_role;');

async function asUser(id, action) {
  await db.exec('reset role;');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('set role authenticated;');
  try { return await action(); } finally {
    await db.exec('reset role;');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
  }
}
async function asService(action) {
  await db.exec('reset role;');
  await db.exec('set role service_role;');
  try { return await action(); } finally { await db.exec('reset role;'); }
}
const { rows: [{ today }] } = await db.query("select (now() at time zone 'Asia/Tokyo')::date::text as today");
const weekday = ((new Date(today+'T00:00:00Z').getUTCDay()+6)%7)+1;

test('RLS protects push tables; only the server can read secrets and claim reminders', async () => {
  const tables = await db.query("select relname,relrowsecurity from pg_class where relname in ('habit_reminders','habit_push_subscriptions','habit_push_deliveries','habit_push_server_config')");
  assert.equal(tables.rowCount,4);
  assert.ok(tables.rows.every((row)=>row.relrowsecurity));
  const rights = await db.query("select has_function_privilege('authenticated','public.claim_due_habit_push_reminders()','EXECUTE') as claim, has_function_privilege('authenticated','public.get_habit_push_public_key()','EXECUTE') as get_public, has_table_privilege('authenticated','public.habit_push_server_config','SELECT') as private_key");
  assert.equal(rights.rows[0].claim,false);
  assert.equal(rights.rows[0].get_public,true);
  assert.equal(rights.rows[0].private_key,false);
});

test('new reminders are disabled by default at 20:00, isolated by user', async () => {
  await asUser(userA, async () => {
    await db.query('insert into public.habits(id,user_id,name,start_date) values ($1,$2::uuid,$3,$4::date)',['h1',userA,'Read',today]);
    await db.query('insert into public.habit_schedule_periods(id,habit_id,user_id,effective_from,weekdays) values ($1,$2,$3::uuid,$4::date,$5::integer[])',['period','h1',userA,today,[weekday]]);
    await db.query('insert into public.habit_reminders(habit_id,user_id) values ($1,$2::uuid)',['h1',userA]);
    const result = await db.query("select enabled,reminder_time::text as time from public.habit_reminders where habit_id='h1'");
    assert.deepEqual(result.rows[0],{ enabled:false, time:'20:00:00' });
  });
  await asUser(userB, async () => {
    assert.equal((await db.query('select * from public.habit_reminders')).rowCount,0);
    await assert.rejects(db.query("insert into public.habit_reminders(habit_id,user_id) values ('h1',$1::uuid)",[userB]));
  });
});

test('browser endpoints must be real push service hosts; device can be rebound to a new account', async () => {
  await asUser(userA,()=>db.query('select public.register_habit_push_subscription($1,$2,$3)',[endpoint,'A'.repeat(87),'B'.repeat(22)]));
  await asUser(userB, async () => {
    assert.equal((await db.query('select * from public.habit_push_subscriptions')).rowCount,0);
    await assert.rejects(db.query('select public.register_habit_push_subscription($1,$2,$3)',['https://example.com/internal','A'.repeat(87),'B'.repeat(22)]),/Unsupported push service endpoint/);
    await db.query('select public.register_habit_push_subscription($1,$2,$3)',[endpoint,'A'.repeat(87),'B'.repeat(22)]);
  });
  await asUser(userA, async () => {
    assert.equal((await db.query('select * from public.habit_push_subscriptions')).rowCount,0);
    await db.query('select public.register_habit_push_subscription($1,$2,$3)',[endpoint,'A'.repeat(87),'B'.repeat(22)]);
  });
});

test('dispatch claims a due active scheduled unchecked habit once per local day', async () => {
  await asUser(userA,()=>db.query("update public.habit_reminders set enabled=true,reminder_time=(now() at time zone 'Asia/Tokyo')::time where habit_id='h1'"));
  const claimed = await asService(()=>db.query('select * from public.claim_due_habit_push_reminders()'));
  assert.equal(claimed.rowCount,1);
  assert.equal(claimed.rows[0].habit_id,'h1');
  assert.equal((await asService(()=>db.query('select * from public.claim_due_habit_push_reminders()'))).rowCount,0);
});

test('completed, paused, off-schedule, and disabled habits do not claim notifications', async () => {
  for(const kind of ['checked','paused','off-day','disabled']) {
    await asUser(userA,async()=>{
      await db.query('insert into public.habits(id,user_id,name,start_date,status) values($1,$2::uuid,$3,$4::date,$5)',[kind,userA,kind,today,kind==='paused'?'paused':'active']);
      await db.query('insert into public.habit_schedule_periods(id,habit_id,user_id,effective_from,weekdays) values($1,$2,$3::uuid,$4::date,$5::integer[])',['p-'+kind,kind,userA,today,kind==='off-day'?[(weekday%7)+1]:[weekday]]);
      await db.query("insert into public.habit_reminders(habit_id,user_id,enabled,reminder_time) values($1,$2::uuid,$3,(now() at time zone 'Asia/Tokyo')::time)",[kind,userA,kind!=='disabled']);
    });
  }
  await asUser(userA,()=>db.query('insert into public.habit_logs(id,habit_id,user_id,checkin_date) values($1,$2,$3::uuid,$4::date)',['log-checked','checked',userA,today]));
  assert.equal((await asService(()=>db.query('select * from public.claim_due_habit_push_reminders()'))).rowCount,0);
});

test('client and Edge source use the same production API and safe notification navigation', async () => {
  const [client,edge,app] = await Promise.all([
    readFile(new URL('../src/features/habits/push.ts',import.meta.url),'utf8'),
    readFile(new URL('../supabase/functions/habit-push-dispatch/index.ts',import.meta.url),'utf8'),
    readFile(new URL('../src/App.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(client,/get_habit_push_public_key/);
  assert.match(client,/select\('endpoint'\)/);
  assert.match(client,/reminder_time: time \+ ':00'/);
  assert.match(edge,/claim_due_habit_push_reminders/);
  assert.match(edge,/x-habit-cron-token/);
  assert.match(edge,/buildPushPayload/);
  assert.match(app,/initialHabitId=\{pushHabitId\}/);
  assert.deepEqual(getPushReminderIntent('?habitReminder=1&habitId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),{habitId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'});
  assert.deepEqual(getPushReminderIntent('?habit=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),{habitId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'});
  assert.equal(getPushReminderIntent('?habit=../etc/passwd'),null);
});
test.after(async()=>{ await db.close(); });
