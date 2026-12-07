import type { Habit, HabitDate, HabitLog, HabitSchedulePeriod } from './types';

export interface HabitMonthCell {
  date: HabitDate;
  day: number;
  inMonth: boolean;
  future: boolean;
  beforeStart: boolean;
  scheduled: boolean;
  completed: boolean;
  canCheckIn: boolean;
}
export interface HabitMonthGrid {
  month: string;
  cells: HabitMonthCell[];
  scheduledCount: number;
  completedCount: number;
  completionRate: number;
}
export function shiftHabitMonth(month: string, delta: number): string;
export function getHabitMonthGrid(habit: Habit, schedules: HabitSchedulePeriod[], completedDates: Iterable<HabitDate>, today: HabitDate, month: string): HabitMonthGrid;
export function getHabitDetailStats(habit: Habit, schedules: HabitSchedulePeriod[], logs: HabitLog[], today: HabitDate): { totalCompleted: number; completed: Set<HabitDate> };
