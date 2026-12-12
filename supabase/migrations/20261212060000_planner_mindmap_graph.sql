-- Planner Phase 2/3: reusable task graph for interactive mind map.
-- Existing projects and tasks keep their data and continue to work in lists/Kanban.
alter table public.planner_tasks
  add column parent_task_id uuid references public.planner_tasks(id) on delete set null,
  add column map_x integer,
  add column map_y integer;

alter table public.planner_tasks
  add constraint planner_map_x_bounds check (map_x is null or map_x between 0 and 4000),
  add constraint planner_map_y_bounds check (map_y is null or map_y between 0 and 4000);

create index planner_tasks_parent_idx on public.planner_tasks(user_id, project_id, parent_task_id)
  where parent_task_id is not null;

-- No child can reference a task belonging to another project or account.
-- Block self-reference and cycles even when a client bypasses the UI.
create function public.planner_validate_parent_task()
returns trigger language plpgsql security invoker set search_path = ''
as $function$
declare parent_project uuid;
declare parent_user uuid;
declare has_cycle boolean;
begin
  if new.parent_task_id is null then return new; end if;
  if new.parent_task_id = new.id then
    raise exception 'Task cannot be its own parent';
  end if;
  select parent.project_id, parent.user_id into parent_project, parent_user
  from public.planner_tasks parent where parent.id = new.parent_task_id;
  if parent_project is null or parent_project <> new.project_id or parent_user <> new.user_id then
    raise exception 'Parent task must be in the same project and account';
  end if;

  with recursive lineage(id,parent_task_id,path) as (
    select p.id,p.parent_task_id,array[p.id]
    from public.planner_tasks p where p.id = new.parent_task_id
    union all
    select p.id,p.parent_task_id, l.path || p.id
    from public.planner_tasks p join lineage l on p.id = l.parent_task_id
    where not p.id = any(l.path)
  )
  select exists(select 1 from lineage where id = new.id) into has_cycle;
  if has_cycle then raise exception 'Mind Map cannot contain cycles'; end if;
  return new;
end
$function$;

create trigger planner_tasks_validate_parent
before insert or update of parent_task_id,project_id,user_id
on public.planner_tasks
for each row execute function public.planner_validate_parent_task();
