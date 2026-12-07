import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getHabitPeriodTotals, getHabitAggregateTotals, getHabitStatistics } from '../src/features/habits/statisticsModel.mjs';

const habit = (id, start_date = '2026-12-28', status = 'active', timezone = 'Asia/Tokyo') => ({
  id, user_id: 'u1', name: id, icon: '📚', color: '#547E9D',
  timezone, start_date, status, created_at: '',
});
const period = (habit_id, effective_from, weekdays, is_paused = false, effective_until = null) => ({
  id: effective_from + habit_id, habit_id, user_id: 'u1',
  effective_from, effective_until, weekdays, is_paused,
});
const history = (schedules, days = []) => ({
  schedules, logs: days.map((checkin_date, i) => ({
    id: String(i), habit_id: schedules[0]?.habit_id ?? 'h1',
    user_id: 'u1', checkin_date, completed_at: '',
  })),
});
const instant = new Date('2027-01-04T03:00:00.000Z'); // Jan 4, 12:00 Tokyo
const allWeekdays = [1, 2, 3, 4, 5, 6, 7];

test('week and month rollovers use ISO dates and do not count future opportunities', () => {
  const h = habit('h1');
  const data = history([period('h1', '2026-12-28', allWeekdays)], [
    '2026-12-28', '2026-12-29', '2026-12-31', '2027-01-01', '2027-01-03', '2027-01-04',
  ]);
  const model = getHabitStatistics([h], { h1: data }, instant, 'Asia/Tokyo');
  assert.equal(model.today, '2027-01-04');
  assert.equal(model.weeks.length, 8);
  assert.equal(model.months.length, 6);
  assert.equal(model.week.key, '2027-01-04');
  assert.deepEqual([model.week.scheduled, model.week.completed, model.week.rate], [1, 1, 100]);
  assert.equal(model.month.key, '2027-01');
  assert.deepEqual([model.month.scheduled, model.month.completed, model.month.rate], [4, 3, 75]);
  assert.deepEqual([model.weeks[6].scheduled, model.weeks[6].completed, model.weeks[6].rate], [7, 5, 71]);
  assert.equal(model.months[4].key, '2026-12');
  assert.deepEqual([model.months[4].scheduled, model.months[4].completed], [4, 3]);
});

test('aggregate completion rate is weighted by scheduled days, not average per habit', () => {
  const h1 = habit('h1'), h2 = habit('h2');
  const periods = {
    h1: history([period('h1', '2027-01-01', [1])], ['2027-01-04']),
    h2: history([period('h2', '2027-01-01', allWeekdays)], []),
  };
  const result = getHabitAggregateTotals([h1, h2], periods, '2027-01-01', '2027-01-04', instant);
  // One Monday-only opportunity and four daily opportunities.
  assert.deepEqual(result, { scheduled: 5, completed: 1, rate: 20 });
});

test('effective-dated schedule changes and pauses preserve historical results', () => {
  const h = habit('h1', '2026-12-28', 'paused');
  const periods = [
    period('h1', '2026-12-28', [1, 3, 5], false, '2026-12-31'),
    period('h1', '2027-01-01', allWeekdays, true, '2027-01-03'),
    period('h1', '2027-01-04', [1, 3, 5]),
  ];
  const input = history(periods, ['2026-12-28', '2026-12-28', '2027-01-01']);
  const totals = getHabitPeriodTotals(h, input, '2026-12-28', '2027-01-04', instant);
  assert.deepEqual(totals, { scheduled: 3, completed: 1, rate: 33 });
});

test('habit timezone cutoff prevents counting tomorrow across year boundary', () => {
  const atBoundary = new Date('2026-12-31T15:30:00.000Z');
  const tokyo = habit('tokyo', '2026-12-31', 'active', 'Asia/Tokyo');
  const losAngeles = habit('la', '2026-12-31', 'active', 'America/Los_Angeles');
  const data = {
    tokyo: history([period('tokyo', '2026-12-31', allWeekdays)], ['2027-01-01']),
    la: history([period('la', '2026-12-31', allWeekdays)], []),
  };
  const model = getHabitStatistics([tokyo, losAngeles], data, atBoundary, 'Asia/Tokyo');
  assert.equal(model.month.key, '2027-01');
  assert.deepEqual([model.month.scheduled, model.month.completed], [1, 1]);
  assert.equal(getHabitPeriodTotals(losAngeles, data.la, '2027-01-01', '2027-01-31', atBoundary).rate, null);
});

test('archived habits are excluded, paused habits remain counted if historical schedules exist', () => {
  const active = habit('active'), archived = habit('archived', '2026-12-28', 'archived');
  const data = {
    active: history([period('active', '2026-12-28', [1])], ['2027-01-04']),
    archived: history([period('archived', '2026-12-28', [1])], ['2027-01-04']),
  };
  const result = getHabitStatistics([active, archived], data, instant, 'Asia/Tokyo');
  assert.equal(result.trackedHabits, 1);
  assert.equal(result.week.scheduled, 1);
  assert.equal(result.weekComparison.length, 1);
});

test('scheduled zero progress shows 0 percent, no scheduled days show null', () => {
  const active = habit('active');
  const data = history([period('active', '2026-12-28', [1])]);
  assert.equal(getHabitPeriodTotals(active, data, '2027-01-04', '2027-01-04', instant).rate, 0);
  assert.equal(getHabitPeriodTotals(active, data, '2027-01-05', '2027-01-05', instant).rate, null);
  assert.equal(getHabitPeriodTotals(active, undefined, '2027-01-04', '2027-01-04', instant).rate, null);
});

test('comparisons sort by completion rate, leaving habits without opportunities at end', () => {
  const habits = [habit('low'), habit('none'), habit('high')];
  const histories = {
    low: history([period('low', '2026-12-28', [1])], []),
    none: history([period('none', '2026-12-28', [2])], []),
    high: history([period('high', '2026-12-28', [1])], ['2027-01-04']),
  };
  const model = getHabitStatistics(habits, histories, instant, 'Asia/Tokyo');
  assert.deepEqual(model.weekComparison.map(({ id, rate }) => [id, rate]), [
    ['high', 100], ['low', 0], ['none', null],
  ]);
});

test('Statistics appears as a separate mobile and desktop screen and preserves Habit Detail navigation', async () => {
  const [dashboard, statistics, css] = await Promise.all([
    readFile(new URL('../src/components/HabitTrackerDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/HabitStatistics.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/index.css', import.meta.url), 'utf8'),
  ]);
  assert.match(dashboard, /const \[showStatistics, setShowStatistics\] = useState\(false\)/);
  assert.match(dashboard, /<HabitStatistics[\s\S]*?onBack=\{\(\) => setShowStatistics\(false\)\}/);
  assert.match(dashboard, /onOpenHabit=\{setSelectedHabitId\}/);
  assert.match(dashboard, /aria-label="Mở thống kê thói quen"/);
  assert.match(statistics, /onClick=\{onBackToHome\}/);
  assert.match(statistics, /onClick=\{onBack\}/);
  assert.match(statistics, /aria-pressed=\{comparisonPeriod === 'week'\}/);
  assert.match(statistics, /aria-pressed=\{comparisonPeriod === 'month'\}/);
  assert.match(statistics, /onClick=\{\(\) => onOpenHabit\(habit.id\)\}/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.tanooki-stat-summary/);
});
