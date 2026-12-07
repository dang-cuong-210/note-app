import { addHabitDays } from './dashboardModel.mjs';
import { completionRate, isoWeekday, scheduledOn } from './calendar.mjs';

/** Month keys and date arithmetic stay on the ISO calendar, never device-local timestamps. */
export function shiftHabitMonth(month, delta) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Invalid habit month');
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7)) - 1;
  return new Date(Date.UTC(year, monthIndex + delta, 1)).toISOString().slice(0, 7);
}

/**
 * One accessible 7-column grid. Off-month cells are visual padding only.
 * Dates follow effective-dated schedule history; only active, scheduled,
 * nonfuture dates on/after the habit start may be edited.
 */
export function getHabitMonthGrid(habit, schedules, completedDates, today, month) {
  const first = `${month}-01`;
  const next = shiftHabitMonth(month, 1) + '-01';
  const last = addHabitDays(next, -1);
  const leading = isoWeekday(first) - 1;
  const daysInMonth = Number(last.slice(-2));
  const cellCount = Math.ceil((leading + daysInMonth) / 7) * 7;
  const start = addHabitDays(first, -leading);
  const done = new Set(completedDates);
  const dates = [];
  const cells = Array.from({ length: cellCount }, (_, index) => {
    const date = addHabitDays(start, index);
    const inMonth = date.slice(0, 7) === month;
    const future = date > today;
    const beforeStart = date < habit.start_date;
    const scheduled = !beforeStart && scheduledOn(date, schedules);
    const completed = scheduled && done.has(date);
    if (inMonth && scheduled && !future) dates.push(date);
    return {
      date,
      day: Number(date.slice(-2)),
      inMonth,
      future,
      beforeStart,
      scheduled,
      completed,
      canCheckIn: inMonth && !future && scheduled && habit.status === 'active',
    };
  });
  return {
    month,
    cells,
    scheduledCount: dates.length,
    completedCount: dates.filter((date) => done.has(date)).length,
    completionRate: completionRate(dates, [...done]),
  };
}

export function getHabitDetailStats(habit, schedules, logs, today) {
  const completed = new Set(logs.map((log) => log.checkin_date));
  const valid = logs.filter((log) => log.checkin_date >= habit.start_date &&
    log.checkin_date <= today && scheduledOn(log.checkin_date, schedules));
  return {
    totalCompleted: new Set(valid.map((log) => log.checkin_date)).size,
    completed,
  };
}
