/** Pure Planner selectors shared by list, Kanban and future editable Mind Map. */
export const PLANNER_TASK_COLUMNS = [
  { status: 'todo', label: 'Cần làm' },
  { status: 'doing', label: 'Đang làm' },
  { status: 'done', label: 'Hoàn thành' },
];

export function plannerToday(date = new Date()) {
  // en-CA renders the local calendar date as YYYY-MM-DD on supported browsers.
  const pad = (value) => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

export function getPlannerProgress(tasks) {
  const total = tasks.length;
  const done = tasks.filter(task => task.status === 'done').length;
  return { done, total, percent: total ? Math.round(done * 100 / total) : 0 };
}

export function getPlannerDeadlineLabel(dueDate, completed, today = plannerToday()) {
  if (!dueDate) return { label: 'Chưa đặt hạn', tone: 'neutral' };
  if (completed) return { label: 'Đã hoàn thành', tone: 'done' };
  if (dueDate < today) return { label: 'Quá hạn', tone: 'overdue' };
  if (dueDate === today) return { label: 'Hạn hôm nay', tone: 'today' };
  return { label: 'Đến hạn ' + dueDate.slice(8, 10) + '/' + dueDate.slice(5, 7), tone: 'upcoming' };
}

export function getProjectPlannerTasks(tasks, projectId) {
  return tasks.filter(task => task.project_id === projectId)
    .sort((a, b) => {
      const first = a.status === 'done' ? 1 : 0;
      const second = b.status === 'done' ? 1 : 0;
      if (first !== second) return first - second;
      if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
      if (Boolean(a.due_date) !== Boolean(b.due_date)) return a.due_date ? -1 : 1;
      const priorities = { high: 0, normal: 1, low: 2 };
      if (a.priority !== b.priority) return priorities[a.priority] - priorities[b.priority];
      return a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
    });
}

export function getPlannerBoardGroups(tasks) {
  return PLANNER_TASK_COLUMNS.map(column => ({
    ...column,
    tasks: tasks.filter(task => task.status === column.status),
  }));
}

export function validatePlannerProject(name) {
  const clean = name.trim();
  if (!clean) return 'Nhập tên dự án.';
  if (clean.length > 120) return 'Tên dự án tối đa 120 ký tự.';
  return null;
}

export function validatePlannerTask(title) {
  const clean = title.trim();
  if (!clean) return 'Nhập tên công việc.';
  if (clean.length > 160) return 'Tên công việc tối đa 160 ký tự.';
  return null;
}
