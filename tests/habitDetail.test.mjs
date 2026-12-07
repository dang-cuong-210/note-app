import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getHabitMonthGrid, getHabitDetailStats, shiftHabitMonth } from '../src/features/habits/detailModel.mjs';

const habit = { id: 'h1', user_id: 'u1', name: 'Học ngoại ngữ', icon: '📚',
  color: '#547E9D', timezone: 'Asia/Tokyo', start_date: '2026-12-01',
  status: 'active', created_at: '' };
const period = (from, until, weekdays, is_paused = false) => ({
  id: from, habit_id: 'h1', user_id: 'u1', effective_from: from,
  effective_until: until, weekdays, is_paused,
});
const schedules = [
  period('2026-12-01', '2026-12-08', [1, 2, 3, 4, 5]),
  period('2026-12-09', null, [1, 3, 5]),
];
const logs = (dates) => dates.map((checkin_date) => ({
  id: checkin_date, habit_id: 'h1', user_id: 'u1', checkin_date, completed_at: '',
}));

test('month navigation crosses year and supports leap February', () => {
  assert.equal(shiftHabitMonth('2026-12', 1), '2027-01');
  assert.equal(shiftHabitMonth('2027-01', -1), '2026-12');
  assert.equal(shiftHabitMonth('2024-01', 1), '2024-02');
  const leapHabit = { ...habit, start_date: '2024-02-01' };
  const allDays = [period('2024-02-01', null, [1, 2, 3, 4, 5, 6, 7])];
  const grid = getHabitMonthGrid(leapHabit, allDays, [], '2024-02-29', '2024-02');
  assert.equal(grid.scheduledCount, 29);
  assert.ok(grid.cells.some((cell) => cell.date === '2024-02-29' && cell.inMonth));
  assert.equal(grid.cells.length % 7, 0);
  assert.throws(() => shiftHabitMonth('2024-13', 1));
});

test('month heatmap honors schedule changes, logged days and future dates', () => {
  const grid = getHabitMonthGrid(habit, schedules, ['2026-12-01', '2026-12-03'], '2026-12-12', '2026-12');
  const day = (value) => grid.cells.find((cell) => cell.date === value);
  assert.equal(day('2026-12-01').completed, true);
  assert.equal(day('2026-12-01').canCheckIn, true);
  assert.equal(day('2026-12-03').completed, true);
  assert.equal(day('2026-12-06').scheduled, false);
  assert.equal(day('2026-12-09').scheduled, true);
  assert.equal(day('2026-12-10').scheduled, false);
  assert.equal(day('2026-12-11').scheduled, true);
  assert.equal(day('2026-12-13').future, true);
  assert.equal(day('2026-12-14').canCheckIn, false);
  assert.equal(grid.scheduledCount, 8);
  assert.equal(grid.completedCount, 2);
  assert.equal(grid.completionRate, 25);
});

test('paused and archived habits cannot mutate history; paused periods do not become missed days', () => {
  const paused = { ...habit, status: 'paused' };
  const archived = { ...habit, status: 'archived' };
  const periods = [period('2026-12-01', '2026-12-04', [1, 2, 3, 4, 5]),
    period('2026-12-05', '2026-12-08', [1, 2, 3, 4, 5], true)];
  const active = getHabitMonthGrid(habit, periods, ['2026-12-01'], '2026-12-08', '2026-12');
  assert.equal(active.scheduledCount, 4);
  assert.equal(active.cells.find((cell) => cell.date === '2026-12-08').scheduled, false);
  assert.equal(getHabitMonthGrid(paused, periods, ['2026-12-01'], '2026-12-08', '2026-12').cells.find((cell) => cell.date === '2026-12-01').canCheckIn, false);
  assert.equal(getHabitMonthGrid(archived, periods, ['2026-12-01'], '2026-12-08', '2026-12').cells.find((cell) => cell.date === '2026-12-01').canCheckIn, false);
});

test('pre-start dates and off-month padding never permit check-ins', () => {
  const started = { ...habit, start_date: '2026-12-10' };
  const grid = getHabitMonthGrid(started, [period('2026-12-10', null, [1, 2, 3, 4, 5, 6, 7])], [], '2026-12-12', '2026-12');
  assert.equal(grid.scheduledCount, 3);
  assert.equal(grid.cells.find((cell) => cell.date === '2026-12-09').canCheckIn, false);
  assert.equal(grid.cells.find((cell) => cell.date === '2026-11-30').inMonth, false);
  assert.equal(grid.cells.find((cell) => cell.date === '2026-11-30').canCheckIn, false);
});

test('total completed counts unique eligible check-ins only', () => {
  const result = getHabitDetailStats(habit, schedules, logs([
    '2026-12-01', '2026-12-01', '2026-12-02', '2026-12-10', '2026-12-31',
  ]), '2026-12-12');
  assert.equal(result.totalCompleted, 2);
});

test('UI links Habit rows to Detail with calendar actions using existing service hook', async () => {
  const [dashboard, detail, styles] = await Promise.all([
    readFile(new URL('../src/components/HabitTrackerDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HabitDetail.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/index.css', import.meta.url), 'utf8'),
  ]);
  assert.match(dashboard, /const \[selectedHabitId, setSelectedHabitId\]/);
  assert.match(dashboard, /<HabitDetail[\s\S]*?onBack=\{\(\) => setSelectedHabitId\(null\)\}/);
  assert.match(dashboard, /onToggleCheckIn=\{\(date, completed\) => toggleCheckIn\(selectedHabit, date, completed\)\}/);
  assert.match(dashboard, /aria-label=\{`Xem chi tiết \$\{habit\.name\}`\}/);
  assert.match(detail, /disabled=\{!isOnline \|\| saving\}/);
  assert.match(detail, /aria-pressed=\{cell\.completed\}/);
  assert.match(detail, /cell\.canCheckIn \?/);
  assert.match(detail, /onBackToHome=\{onBackToHome\}/);
  assert.match(styles, /@media \(max-width: 767px\)[\s\S]*?\.tanooki-habit-heatmap-day/);
});
