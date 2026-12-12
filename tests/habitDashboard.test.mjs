import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  addHabitDays,
  dateInTimezone,
  getHabitMetrics,
  getWeekHabitDate,
  isHabitDateScheduled,
  startOfHabitWeek,
} from '../src/features/habits/dashboardModel.mjs';

const [dashboard, sidebar, app] = await Promise.all([
  readFile(new URL('../src/components/HabitTrackerDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/DesktopSidebar.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
]);
const mobileNavigation = await readFile(new URL('../src/components/MobileAppNavigation.tsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');

test('dashboard calendar helpers use ISO weeks and timezone-local dates', () => {
  const instant = new Date('2026-11-04T16:30:00.000Z');
  assert.equal(dateInTimezone(instant, 'Pacific/Honolulu'), '2026-11-04');
  assert.equal(dateInTimezone(instant, 'Pacific/Kiritimati'), '2026-11-05');
  assert.equal(startOfHabitWeek('2026-11-04'), '2026-11-02');
  assert.equal(getWeekHabitDate('2026-11-02', -1, 0), '2026-10-26');
  assert.equal(getWeekHabitDate('2026-11-02', 0, 6), '2026-11-08');
  assert.equal(addHabitDays('2026-11-30', 1), '2026-12-01');
});

test('habit dashboard metrics honor recurrence, check-ins, streaks and completion rate', () => {
  const habit = {
    id: 'read', user_id: 'user', name: 'Read', icon: '📚', color: '#C94A3D',
    timezone: 'Asia/Tokyo', start_date: '2026-11-02', status: 'active', created_at: '',
  };
  const schedules = [{
    id: 'weekdays', habit_id: 'read', user_id: 'user', effective_from: '2026-11-02',
    effective_until: null, weekdays: [1, 2, 3, 4, 5], is_paused: false,
  }];
  const logs = ['2026-11-02', '2026-11-03'].map((checkin_date, index) => ({
    id: `log-${index}`, habit_id: 'read', user_id: 'user', checkin_date, completed_at: '',
  }));
  const metrics = getHabitMetrics(habit, schedules, logs, '2026-11-04');
  assert.equal(metrics.todayScheduled, true);
  assert.equal(metrics.completedToday, false);
  assert.equal(metrics.currentStreak, 2);
  assert.equal(metrics.longestStreak, 2);
  assert.equal(metrics.completionRate, 67);
  assert.equal(isHabitDateScheduled('2026-11-08', schedules), false);
});

test('desktop sidebar adds only the Thói quen CalendarCheck navigation entry', () => {
  assert.match(sidebar, /label: 'Thói quen', icon: CalendarCheck, view: \{ kind: 'habits' \}/);
  assert.match(app, /<HabitTrackerDashboard userId=\{user\.id\} onBackToHome=\{openMobileHome\} initialHabitId=\{pushHabitId\} \/>/);
  assert.match(app, /view\.kind !== 'habits'/);
});

test('mobile More menu opens the shared Habit Tracker dashboard', () => {
  assert.match(mobileNavigation, /label: 'Thói quen', icon: CalendarCheck, action: \(\) => onNavigate\(\{ kind: 'habits' \}\)/);
  assert.match(app, /const showMobileMore = .*view\.kind !== 'habits'/);
  assert.match(app, /const showHabits = view\.kind === 'habits'/);
  assert.match(app, /const showMobileBottomNav = !showHabits && !showPlanner && !showSettings && shouldShowMobileBottomNav\(/);
  assert.match(app, /\{showMobileBottomNav && \(\s*<MobileBottomNav/);
  assert.doesNotMatch(app, /if \(view\.kind === 'habits'\) setView\(\{ kind: 'all' \}\)/);
});

test('Habit Tracker reuses the shared dashboard and adds a mobile Tanooki brand header', () => {
  assert.match(dashboard, /tanooki-habit-mobile-brand.*TanookiMark.*Tanooki/s);
  assert.match(dashboard, /habitState\.checkIn\(habit\.id, date\)/);
  assert.match(dashboard, /habitState\.undoCheckIn\(habit\.id, date\)/);
});

test('Habit Tracker mobile content keeps only compact safe-area bottom padding while desktop spacing stays unchanged', () => {
  assert.match(styles, /\.tanooki-habits-content \{[^}]*padding: 28px 36px 36px;/);
  assert.match(styles, /@media \(max-width: 767px\) \{\s*\.tanooki-habits-content \{ padding: calc\(18px \+ env\(safe-area-inset-top\)\) 16px calc\(24px \+ env\(safe-area-inset-bottom\)\); \}/);
});

test('dashboard loads real Habit schedules/logs, toggles check-ins and disables future dates', () => {
  assert.match(dashboard, /useHabits\(userId\)/);
  assert.match(dashboard, /listHabitSchedules\(habit\.id\)/);
  assert.match(dashboard, /listHabitLogs\(habit\.id, habit\.start_date, today\)/);
  assert.match(dashboard, /habitState\.checkIn\(habit\.id, date\)/);
  assert.match(dashboard, /habitState\.undoCheckIn\(habit\.id, date\)/);
  assert.match(dashboard, /disabled=\{future \|\| habitState\.saving\}/);
  assert.match(dashboard, /role="dialog" aria-modal="true"/);
});
