export type PlannerProjectStatus = 'active' | 'archived';
export type PlannerTaskStatus = 'todo' | 'doing' | 'done';
export type PlannerTaskPriority = 'low' | 'normal' | 'high';

export interface PlannerProject {
  id: string;
  user_id: string;
  name: string;
  description: string;
  due_date: string | null;
  status: PlannerProjectStatus;
  created_at: string;
  updated_at: string;
}
export interface PlannerTask {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  description: string;
  status: PlannerTaskStatus;
  priority: PlannerTaskPriority;
  due_date: string | null;
  start_date: string | null;
  sort_order: number;
  parent_task_id: string | null;
  map_x: number | null;
  map_y: number | null;
  created_at: string;
  updated_at: string;
}
export type PlannerProjectInput = Pick<PlannerProject, 'name' | 'description' | 'due_date'>;
export interface PlannerNoteLink {
  task_id: string;
  note_id: string;
  user_id: string;
  created_at: string;
}
export type PlannerTaskInput = Pick<PlannerTask, 'project_id' | 'title' | 'description' | 'priority' | 'start_date' | 'due_date'> & { parent_task_id?: string | null };
