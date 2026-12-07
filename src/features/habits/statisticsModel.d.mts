import type { Habit, HabitSchedulePeriod, HabitLog, HabitDate, HabitStatus } from './types';

export interface HabitHistoryForStats {
  schedules: HabitSchedulePeriod[];
  logs: HabitLog[];
}
export interface HabitPeriodTotals {
  scheduled: number;
  completed: number;
  rate: number | null;
}
export interface HabitStatisticsPeriod extends HabitPeriodTotals {
  key: string;
  from: HabitDate;
  through: HabitDate;
}
export interface HabitComparison extends HabitPeriodTotals {
  id: string;
  name: string;
  icon: string;
  color: string;
  status: HabitStatus;
}
export interface HabitStatisticsModel {
  today: HabitDate;
  trackedHabits: number;
  week: HabitStatisticsPeriod;
  month: HabitStatisticsPeriod;
  weeks: HabitStatisticsPeriod[];
  months: HabitStatisticsPeriod[];
  weekComparison: HabitComparison[];
  monthComparison: HabitComparison[];
}
export function getHabitPeriodTotals(
  habit: Habit, history: HabitHistoryForStats | undefined,
  from: HabitDate, through: HabitDate, instant?: Date
): HabitPeriodTotals;
export function getHabitAggregateTotals(
  habits: Habit[], historyById: Record<string, HabitHistoryForStats>,
  from: HabitDate, through: HabitDate, instant?: Date
): HabitPeriodTotals;
export function getHabitStatistics(
  habits: Habit[], historyById: Record<string, HabitHistoryForStats>,
  instant?: Date, referenceTimezone?: string
): HabitStatisticsModel;
