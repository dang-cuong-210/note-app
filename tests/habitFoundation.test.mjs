import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [services, hook, baseMigration, integrityMigration, runtimeMigration] = await Promise.all([
  readFile(new URL('../src/features/habits/services.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/habits/useHabits.ts', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261104000000_create_habit_tracker_tables.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261104001000_habit_tracker_integrity.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261104002000_habit_tracker_runtime_validation.sql', import.meta.url), 'utf8'),
]);

test('Habit Tracker data mutations stay cloud-only and verify the current account', () => {
  assert.match(services, /import \{ supabase \} from '@\/lib\/supabase'/);
  assert.match(services, /navigator\.onLine === false/);
  assert.match(services, /supabase\.auth\.getUser\(\)/);
  assert.match(services, /userId !== expectedUserId/);
  assert.match(services, /rpc\('create_habit'/);
  assert.match(services, /\.eq\('user_id', userId\)/);
  assert.doesNotMatch(services, /indexedDB|localStorage|offlineQueue/i);
});

test('Habit state handles loading/errors and discards stale account requests', () => {
  assert.match(hook, /setLoading\(true\)/);
  assert.match(hook, /setError\(errorMessage\(cause\)\)/);
  assert.match(hook, /onAuthStateChange/);
  assert.match(hook, /requestId\.current === currentRequest && activeUserId\.current === owner/);
  assert.match(hook, /addEventListener\('offline'/);
  assert.match(hook, /setHabits\(\[\]\)/);
});

test('Habit migrations isolate owners and validate check-ins and schedule history', () => {
  for (const table of ['habits', 'habit_schedule_periods', 'habit_logs']) {
    assert.match(baseMigration, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
  }
  assert.match(baseMigration, /FOREIGN KEY \(habit_id, user_id\) REFERENCES public\.habits\(id, user_id\)/);
  assert.match(baseMigration, /UNIQUE \(habit_id, checkin_date\)/);
  assert.match(integrityMigration, /Overlapping schedule periods/);
  assert.match(integrityMigration, /Date not scheduled for this habit/);
  assert.match(runtimeMigration, /pg_catalog\.pg_timezone_names/);
  assert.match(runtimeMigration, /Inactive habit cannot be checked in/);
  assert.match(runtimeMigration, /Started schedule periods cannot be rewritten/);
  assert.match(runtimeMigration, /Started schedule periods cannot be deleted/);
  assert.match(runtimeMigration, /CREATE FUNCTION public\.create_habit/);
  assert.match(runtimeMigration, /GRANT EXECUTE ON FUNCTION public\.create_habit/);
});
