import { completionRate, currentStreak, scheduledOn, isoWeekday } from './calendar.mjs';

export const HABIT_WEEKDAYS = [
  { value: 1, short: 'T2', label: 'Thứ Hai' },
  { value: 2, short: 'T3', label: 'Thứ Ba' },
  { value: 3, short: 'T4', label: 'Thứ Tư' },
  { value: 4, short: 'T5', label: 'Thứ Năm' },
  { value: 5, short: 'T6', label: 'Thứ Sáu' },
  { value: 6, short: 'T7', label: 'Thứ Bảy' },
  { value: 7, short: 'CN', label: 'Chủ Nhật' },
];

export function dateInTimezone(value = new Date(), timezone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function addHabitDays(date, amount) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + amount);
  return result.toISOString().slice(0, 10);
}

export function startOfHabitWeek(date) {
  const weekday = isoWeekday(date);
  return addHabitDays(date, 1 - weekday);
}

export function habitDateRange(from, through) {
  const dates = [];
  for (let date = from; date <= through; date = addHabitDays(date, 1)) dates.push(date);
  return dates;
}

export function getHabitMetrics(habit, schedules, logs, today) {
  const through = today < habit.start_date ? habit.start_date : today;
  const dates = habitDateRange(habit.start_date, through);
  const scheduledDates = dates.filter((date) => scheduledOn(date, schedules));
  const completedDates = new Set(logs.map((log) => log.checkin_date));
  let longestStreak = 0;
  let currentRun = 0;
  for (const date of scheduledDates) {
    if (completedDates.has(date)) {
      currentRun += 1;
      longestStreak = Math.max(longestStreak, currentRun);
    } else {
      currentRun = 0;
    }
  }

  const todayScheduled = habit.status === 'active' && scheduledOn(today, schedules);
  return {
    today,
    todayScheduled,
    completedToday: todayScheduled && completedDates.has(today),
    scheduledDates,
    completedDates,
    currentStreak: habit.status === 'active'
      ? currentStreak(scheduledDates, [...completedDates], today)
      : 0,
    longestStreak,
    completionRate: completionRate(scheduledDates, [...completedDates]),
  };
}

export function getWeekHabitDate(weekStart, weekOffset, dayIndex) {
  return addHabitDays(weekStart, (weekOffset * 7) + dayIndex);
}

export function isHabitDateScheduled(date, schedules) {
  return scheduledOn(date, schedules);
}
