-- Tanooki Planner Phase 4: optional planned start date for Timeline/Calendar.
-- Existing task rows remain intact; no start date is inferred from creation time.
alter table public.planner_tasks
  add column start_date date;

alter table public.planner_tasks
  add constraint planner_tasks_date_range_valid
  check (start_date is null or due_date is null or start_date <= due_date);

create index planner_tasks_start_idx
  on public.planner_tasks(user_id,project_id,start_date)
  where start_date is not null;
