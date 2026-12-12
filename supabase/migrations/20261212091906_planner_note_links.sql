-- Tanooki Planner Phase 5: owner-isolated links between work tasks and existing Notes.
-- No note content is copied into Planner. A deletion of either side cascades only the link.
alter table public.planner_tasks
  add constraint planner_tasks_id_user_unique unique (id,user_id);
alter table public.notes
  add constraint notes_id_user_unique unique (id,user_id);

create table public.planner_note_links (
  task_id uuid not null,
  note_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id,note_id),
  constraint planner_note_links_task_owner_fk foreign key (task_id,user_id)
    references public.planner_tasks(id,user_id) on delete cascade,
  constraint planner_note_links_note_owner_fk foreign key (note_id,user_id)
    references public.notes(id,user_id) on delete cascade
);
create index planner_note_links_user_note_idx on public.planner_note_links(user_id,note_id);
alter table public.planner_note_links enable row level security;
create policy planner_note_links_select_own on public.planner_note_links
  for select to authenticated using ((select auth.uid()) = user_id);
create policy planner_note_links_insert_own on public.planner_note_links
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy planner_note_links_delete_own on public.planner_note_links
  for delete to authenticated using ((select auth.uid()) = user_id);
-- No update policy: moving a link requires unlink + link with both FKs rechecked.
grant select,insert,delete on public.planner_note_links to authenticated,service_role;
