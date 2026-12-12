import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Planner remounts when switching between Guest Mode and any signed-in account', async () => {
  const app = await read('../src/App.tsx');
  assert.match(app, /<PlannerWorkspace\s+key=\{user\?\.id \?\? 'tanooki-guest'\}\s+userId=\{user\?\.id \?\? null\}/);
});

test('Guest Planner local data and authenticated Planner queries remain separately scoped', async () => {
  const hook = await read('../src/features/planner/usePlannerData.ts');
  assert.match(hook, /const GUEST_PLANNER_KEY = 'tanooki:planner:guest:v1'/);
  assert.match(hook, /const guest = !userId/);
  assert.match(hook, /if \(guest\) \{\s*const state = readGuestPlanner\(\)/);
  assert.match(hook, /\.from\('planner_projects'\)\.select\('\*'\)\.eq\('user_id', userId\)/);
  assert.match(hook, /\.from\('planner_tasks'\)\.select\('\*'\)\.eq\('user_id', userId\)/);
  assert.match(hook, /\.from\('planner_note_links'\)\.select\('\*'\)\.eq\('user_id', userId\)/);
});
