import type { PlannerTask, PlannerTaskPriority, PlannerTaskStatus } from './types';
export const PLANNER_TASK_COLUMNS: ReadonlyArray<{status: PlannerTaskStatus; label: string}>;
export function plannerToday(date?: Date): string;
export function getPlannerProgress(tasks: PlannerTask[]): {done: number; total: number; percent: number};
export function getPlannerDeadlineLabel(
  dueDate: string | null,
  completed: boolean,
  today?: string,
): {label: string; tone: 'neutral' | 'done' | 'overdue' | 'today' | 'upcoming'};
export function getProjectPlannerTasks(tasks: PlannerTask[], projectId: string): PlannerTask[];
export function getPlannerBoardGroups(tasks: PlannerTask[]): Array<{status: PlannerTaskStatus; label: string; tasks: PlannerTask[]}>;
export function validatePlannerProject(name: string): string | null;
export function validatePlannerTask(title: string): string | null;
