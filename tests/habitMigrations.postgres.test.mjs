import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migrationFiles = [
  '../supabase/migrations/20261104000000_create_habit_tracker_tables.sql',
  '../supabase/migrations/20261104001000_habit_tracker_integrity.sql',
  '../supabase/migrations/20261104002000_habit_tracker_runtime_validation.sql',
];
const migrations = await Promise.all(migrationFiles.map((file) =>
  readFile(new URL(file, import.meta.url), 'utf8')));

const db = new PGlite();
const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let nextId = 0;

function id(prefix) {
  nextId += 1;
  return `${prefix}-${nextId}`;
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

async function localToday(timezone = 'Asia/Tokyo') {
  const result = await db.query(
    'SELECT (now() AT TIME ZONE $1)::date::text AS day',
    [timezone],
  );
  return result.rows[0].day;
}

async function asUser(userId, action) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await db.exec('SET ROLE authenticated');
  try {
    return await action();
  } finally {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
  }
}

async function createHabit({
  userId = userA,
  timezone = 'Asia/Tokyo',
  name = 'Read',
  startDate,
  weekdays = [1, 2, 3, 4, 5, 6, 7],
  schedulePaused = false,
} = {}) {
  const start = startDate ?? shiftDate(await localToday(timezone), -14);
  const habitId = id('habit');
  const scheduleId = id('schedule');
  await asUser(userId, async () => {
    if (schedulePaused) {
      await db.query(
        `INSERT INTO public.habits (id, user_id, name, timezone, start_date)
         VALUES ($1, $2, $3, $4, $5::date)`,
        [habitId, userId, name, timezone, start],
      );
      await db.query(
        `INSERT INTO public.habit_schedule_periods
         (id, habit_id, user_id, effective_from, weekdays, is_paused)
         VALUES ($1, $2, $3, $4::date, $5::integer[], true)`,
        [scheduleId, habitId, userId, start, weekdays],
      );
      return;
    }
    await db.query(
      `SELECT * FROM public.create_habit($1, $2, $3, '📚', '#B65F45', $4, $5::date, $6::integer[])`,
      [habitId, scheduleId, name, timezone, start, weekdays],
    );
  });
  return { habitId, scheduleId, userId, timezone, startDate: start };
}

async function insertLog(habit, date, logId = id('log')) {
  return asUser(habit.userId, () => db.query(
    `INSERT INTO public.habit_logs (id, habit_id, user_id, checkin_date)
     VALUES ($1, $2, $3, $4::date) RETURNING id`,
    [logId, habit.habitId, habit.userId, date],
  ));
}

async function rejectsSql(action, message) {
  await assert.rejects(action, (error) => {
    if (message) assert.match(error.message, message);
    return true;
  });
}

await db.exec(`
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE anon NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  INSERT INTO auth.users (id) VALUES ('${userA}'), ('${userB}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
`);

for (const migration of migrations) await db.exec(migration);
await db.exec(`
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.habits,
    public.habit_schedule_periods, public.habit_logs TO authenticated;
  GRANT USAGE ON SCHEMA public TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION public.create_habit(text, text, text, text, text, text, date, integer[])
    TO anon;
`);

test('PGlite applies the Habit Tracker PostgreSQL migrations', async () => {
  const result = await db.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('habits', 'habit_schedule_periods', 'habit_logs')
    ORDER BY table_name
  `);
  assert.deepEqual(result.rows.map((row) => row.table_name), [
    'habit_logs', 'habit_schedule_periods', 'habits',
  ]);
});

test('RLS isolates habit data between accounts and rejects cross-owner writes', async () => {
  const habit = await createHabit({ userId: userA });
  await insertLog(habit, await localToday(habit.timezone));
  await asUser(userB, async () => {
    for (const table of ['habits', 'habit_schedule_periods', 'habit_logs']) {
      const ownerKey = table === 'habits' ? 'id' : 'habit_id';
      const hidden = await db.query(
        `SELECT id FROM public.${table} WHERE ${ownerKey} = $1`, [habit.habitId],
      );
      assert.equal(hidden.rowCount, 0, `${table} should be hidden from another account`);
    }
    await rejectsSql(db.query(
      `INSERT INTO public.habit_logs (id, habit_id, user_id, checkin_date)
       VALUES ($1, $2, $3, $4::date)`,
      [id('cross-log'), habit.habitId, userB, await localToday(habit.timezone)],
    ));
  });
  const visible = await asUser(userA, () => db.query(
    'SELECT id FROM public.habits WHERE id = $1', [habit.habitId],
  ));
  assert.equal(visible.rowCount, 1);
});

test('create_habit atomically creates the habit and its first recurring schedule', async () => {
  const habit = await createHabit({ weekdays: [1, 3, 5] });
  const rows = await asUser(userA, () => db.query(
    `SELECT h.id, p.effective_from::text AS effective_from, p.weekdays
     FROM public.habits h JOIN public.habit_schedule_periods p ON p.habit_id = h.id
     WHERE h.id = $1`, [habit.habitId],
  ));
  assert.equal(rows.rowCount, 1);
  assert.equal(rows.rows[0].effective_from, habit.startDate);
  assert.deepEqual(rows.rows[0].weekdays, [1, 3, 5]);

  await rejectsSql(db.query(
    `SELECT * FROM public.create_habit($1, $2, 'Unauthenticated', '📚', '#B65F45',
      'Asia/Tokyo', $3::date, ARRAY[1]::integer[])`,
    [id('unauth-habit'), id('unauth-schedule'), habit.startDate],
  ), /Sign in before creating a habit/);

  const rolledBackHabitId = id('invalid-habit');
  await asUser(userA, () => rejectsSql(db.query(
    `SELECT * FROM public.create_habit($1, $2, 'Invalid schedule', '📚', '#B65F45',
      'Asia/Tokyo', $3::date, ARRAY[0]::integer[])`,
    [rolledBackHabitId, id('invalid-schedule'), habit.startDate],
  )));
  const rolledBack = await asUser(userA, () => db.query(
    'SELECT id FROM public.habits WHERE id = $1', [rolledBackHabitId],
  ));
  assert.equal(rolledBack.rowCount, 0);
});

test('check-ins accept scheduled dates and reject future, pre-start, and off-schedule dates', async () => {
  const today = await localToday();
  const habit = await createHabit({
    startDate: shiftDate(today, -14),
    weekdays: [1, 2, 3, 4, 5, 6, 7],
  });
  await insertLog(habit, today);
  await rejectsSql(insertLog(habit, shiftDate(today, 1)), /outside permitted range/);
  await rejectsSql(insertLog(habit, shiftDate(habit.startDate, -1)), /outside permitted range/);

  const todayWeekday = (new Date(`${today}T00:00:00Z`).getUTCDay() || 7);
  const offDay = shiftDate(today, -((todayWeekday % 7) + 1));
  const weekdays = [((todayWeekday % 7) + 1)];
  const offScheduleHabit = await createHabit({
    startDate: shiftDate(today, -14), weekdays,
  });
  await rejectsSql(insertLog(offScheduleHabit, offDay), /Date not scheduled/);
});

test('timezone-local calendar dates are used for check-in validation', async () => {
  for (const timezone of ['Pacific/Kiritimati', 'Pacific/Honolulu']) {
    const today = await localToday(timezone);
    const habit = await createHabit({ timezone, startDate: shiftDate(today, -3) });
    await insertLog(habit, today);
    await rejectsSql(insertLog(habit, shiftDate(today, 1)), /outside permitted range/);
  }

  const habit = await createHabit();
  await rejectsSql(asUser(userA, () => db.query(
    'UPDATE public.habits SET timezone = $2 WHERE id = $1', [habit.habitId, 'Not/A_Timezone'],
  )), /Invalid habit timezone/);
});

test('paused and archived habits and paused schedule periods cannot be checked in', async () => {
  const today = await localToday();
  const globallyPaused = await createHabit();
  await asUser(userA, () => db.query(
    "UPDATE public.habits SET status = 'paused' WHERE id = $1", [globallyPaused.habitId],
  ));
  await rejectsSql(insertLog(globallyPaused, today), /Inactive habit/);

  const archived = await createHabit();
  await asUser(userA, () => db.query(
    "UPDATE public.habits SET status = 'archived' WHERE id = $1", [archived.habitId],
  ));
  await rejectsSql(insertLog(archived, today), /Inactive habit/);

  const pausedPeriod = await createHabit({ schedulePaused: true });
  await rejectsSql(insertLog(pausedPeriod, today), /Date not scheduled/);
});

test('schedule changes preserve history and allow a future cutover', async () => {
  const today = await localToday();
  const yesterday = shiftDate(today, -1);
  const tomorrow = shiftDate(today, 1);
  const habit = await createHabit({ startDate: shiftDate(today, -14) });
  await insertLog(habit, yesterday);

  await rejectsSql(asUser(userA, () => db.query(
    'UPDATE public.habit_schedule_periods SET weekdays = ARRAY[1] WHERE id = $1',
    [habit.scheduleId],
  )), /Started schedule periods cannot be rewritten/);

  await asUser(userA, async () => {
    await db.query(
      'UPDATE public.habit_schedule_periods SET effective_until = $2::date WHERE id = $1',
      [habit.scheduleId, today],
    );
    await db.query(
      `INSERT INTO public.habit_schedule_periods
       (id, habit_id, user_id, effective_from, weekdays)
       VALUES ($1, $2, $3, $4::date, ARRAY[1,2,3,4,5,6,7])`,
      [id('future-schedule'), habit.habitId, userA, tomorrow],
    );
    const log = await db.query(
      'SELECT checkin_date::text AS day FROM public.habit_logs WHERE habit_id = $1',
      [habit.habitId],
    );
    assert.deepEqual(log.rows.map((row) => row.day), [yesterday]);
  });

  const overlap = await createHabit({ startDate: tomorrow });
  await rejectsSql(asUser(userA, () => db.query(
    `INSERT INTO public.habit_schedule_periods
     (id, habit_id, user_id, effective_from, weekdays)
     VALUES ($1, $2, $3, $4::date, ARRAY[1])`,
    [id('overlap'), overlap.habitId, userA, overlap.startDate],
  )), /Overlapping schedule periods/);
});

test('duplicate check-ins are idempotent and deleting a habit cascades its data', async () => {
  const today = await localToday();
  const habit = await createHabit();
  const logId = id('duplicate-log');
  const insertIdempotently = () => asUser(userA, () => db.query(
    `INSERT INTO public.habit_logs (id, habit_id, user_id, checkin_date)
     VALUES ($1, $2, $3, $4::date)
     ON CONFLICT (habit_id, checkin_date) DO NOTHING RETURNING id`,
    [logId, habit.habitId, userA, today],
  ));
  assert.equal((await insertIdempotently()).rowCount, 1);
  assert.equal((await insertIdempotently()).rowCount, 0);

  await asUser(userA, () => db.query('DELETE FROM public.habits WHERE id = $1', [habit.habitId]));
  const orphaned = await db.query(
    `SELECT (SELECT count(*) FROM public.habit_schedule_periods WHERE habit_id = $1)::int AS schedules,
            (SELECT count(*) FROM public.habit_logs WHERE habit_id = $1)::int AS logs`,
    [habit.habitId],
  );
  assert.deepEqual(orphaned.rows[0], { schedules: 0, logs: 0 });
});

test('timezone is immutable after the first check-in', async () => {
  const habit = await createHabit();
  await insertLog(habit, await localToday(habit.timezone));
  await rejectsSql(asUser(userA, () => db.query(
    'UPDATE public.habits SET timezone = $2 WHERE id = $1',
    [habit.habitId, 'Pacific/Honolulu'],
  )), /cannot change after check-ins exist/);
});

test.after(async () => {
  await db.close();
});
