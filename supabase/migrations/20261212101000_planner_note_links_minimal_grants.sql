-- Supabase grants tables to anon/authenticated by default; narrow the new link table.
-- RLS remains enabled. Keep service_role grants for server-side cleanup.
revoke all on public.planner_note_links from public, anon, authenticated;
grant select, insert, delete on public.planner_note_links to authenticated;
