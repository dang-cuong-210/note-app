-- Tanooki Planner Phase 1: project-based plans and deadline-aware tasks.
-- No modification to Notes, Habits, Notebooks or their existing rows.
create table public.planner_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  due_date date,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id)
);
create index planner_projects_owner_idx on public.planner_projects(user_id, updated_at desc);
alter table public.planner_projects enable row level security;
create policy planner_projects_select_own on public.planner_projects
  for select to authenticated using ((select auth.uid()) = user_id);
create policy planner_projects_insert_own on public.planner_projects
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy planner_projects_update_own on public.planner_projects
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy planner_projects_delete_own on public.planner_projects
  for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.planner_projects to authenticated, service_role;

create table public.planner_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status text not null default 'todo' check (status in ('todo','doing','done')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  due_date date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint planner_tasks_project_owner_fk foreign key (project_id,user_id)
    references public.planner_projects(id,user_id) on delete cascade
);
create index planner_tasks_project_idx on public.planner_tasks(user_id,project_id,sort_order,created_at);
create index planner_tasks_due_idx on public.planner_tasks(user_id,due_date) where status <> 'done';
alter table public.planner_tasks enable row level security;
create policy planner_tasks_select_own on public.planner_tasks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy planner_tasks_insert_own on public.planner_tasks
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy planner_tasks_update_own on public.planner_tasks
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy planner_tasks_delete_own on public.planner_tasks
  for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.planner_tasks to authenticated, service_role;

create function public.planner_set_updated_at() returns trigger language plpgsql set search_path = ''
as $trigger$
begin
  new.updated_at := now();
  return new;
end
$trigger$;
create trigger planner_projects_updated_at before update on public.planner_projects
  for each row execute function public.planner_set_updated_at();
create trigger planner_tasks_updated_at before update on public.planner_tasks
  for each row execute function public.planner_set_updated_at();
