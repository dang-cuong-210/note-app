import { addHabitDays, dateInTimezone, habitDateRange, startOfHabitWeek } from './dashboardModel.mjs';
import { scheduledOn } from './calendar.mjs';
import { shiftHabitMonth } from './detailModel.mjs';

/**
 * A completion opportunity is one scheduled day for one habit.
 * Respect every habit's effective-dated recurrence, start date and timezone.
 * Paused periods are excluded by scheduledOn; archived habits are excluded from the
 * aggregate without rewriting or deleting their historical check-ins.
 */
export function getHabitPeriodTotals(habit, history, from, through, instant = new Date()) {
  const cutoff = dateInTimezone(instant, habit.timezone);
  const begin = habit.start_date > from ? habit.start_date : from;
  const end = cutoff < through ? cutoff : through;
  if (!history || begin > end) return { scheduled: 0, completed: 0, rate: null };
  const done = new Set(history.logs.map((log) => log.checkin_date));
  let scheduled = 0;
  let completed = 0;
  for (const date of habitDateRange(begin, end)) {
    if (!scheduledOn(date, history.schedules)) continue;
    scheduled += 1;
    if (done.has(date)) completed += 1;
  }
  return { scheduled, completed, rate: scheduled ? Math.round(100 * completed / scheduled) : null };
}

export function getHabitAggregateTotals(habits, historyById, from, through, instant = new Date()) {
  let scheduled = 0;
  let completed = 0;
  for (const habit of habits) {
    if (habit.status === 'archived') continue;
    const totals = getHabitPeriodTotals(habit, historyById[habit.id], from, through, instant);
    scheduled += totals.scheduled;
    completed += totals.completed;
  }
  return { scheduled, completed, rate: scheduled ? Math.round(100 * completed / scheduled) : null };
}

export function getHabitStatistics(habits, historyById, instant = new Date(), referenceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') {
  const today = dateInTimezone(instant, referenceTimezone);
  const thisWeek = startOfHabitWeek(today);
  const thisMonth = today.slice(0, 7);
  const visible = habits.filter((habit) => habit.status !== 'archived');

  const weeks = Array.from({ length: 8 }, (_, index) => {
    const from = addHabitDays(thisWeek, 7 * (index - 7));
    const through = addHabitDays(from, 6);
    return { key: from, from, through, ...getHabitAggregateTotals(visible, historyById, from, through, instant) };
  });
  const months = Array.from({ length: 6 }, (_, index) => {
    const key = shiftHabitMonth(thisMonth, index - 5);
    const from = key + '-01';
    const through = addHabitDays(shiftHabitMonth(key, 1) + '-01', -1);
    return { key, from, through, ...getHabitAggregateTotals(visible, historyById, from, through, instant) };
  });

  const comparisons = (period) => visible.map((habit) => ({
    id: habit.id, name: habit.name, icon: habit.icon, color: habit.color, status: habit.status,
    ...getHabitPeriodTotals(habit, historyById[habit.id], period.from, period.through, instant),
  })).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) ||
    b.scheduled - a.scheduled || a.name.localeCompare(b.name, 'vi'));

  return {
    today,
    trackedHabits: visible.length,
    week: weeks[weeks.length - 1],
    month: months[months.length - 1],
    weeks,
    months,
    weekComparison: comparisons(weeks[weeks.length - 1]),
    monthComparison: comparisons(months[months.length - 1]),
  };
}
