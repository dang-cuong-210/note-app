import type { Habit, HabitDate, HabitLog, HabitSchedulePeriod, HabitWeekday } from './types';

export const HABIT_WEEKDAYS: { value: HabitWeekday; short: string; label: string }[];
export function dateInTimezone(value?: Date, timezone?: string): HabitDate;
export function addHabitDays(date: HabitDate, amount: number): HabitDate;
export function startOfHabitWeek(date: HabitDate): HabitDate;
export function habitDateRange(from: HabitDate, through: HabitDate): HabitDate[];
export function getHabitMetrics(habit: Habit, schedules: HabitSchedulePeriod[], logs: HabitLog[], today: HabitDate): {
  today: HabitDate;
  todayScheduled: boolean;
  completedToday: boolean;
  scheduledDates: HabitDate[];
  completedDates: Set<HabitDate>;
  currentStreak: number;
  longestStreak: number;
  completionRate: number;
};
export function getWeekHabitDate(weekStart: HabitDate, weekOffset: number, dayIndex: number): HabitDate;
export function isHabitDateScheduled(date: HabitDate, schedules: HabitSchedulePeriod[]): boolean;
