create table public.notebook_covers (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  folder_id text not null references public.folders(id) on delete cascade,
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  title text not null default '' check (char_length(title) <= 80),
  image text not null default '' check (char_length(image) <= 670000 and (image = '' or image ~ '^data:image/(png|jpeg|webp);base64,')),
  stickers jsonb not null default '[]'::jsonb check (jsonb_typeof(stickers) = 'array' and jsonb_array_length(stickers) <= 12 and octet_length(stickers::text) <= 16000),
  updated_at timestamptz not null default now(),
  primary key (user_id, folder_id)
);
alter table public.notebook_covers enable row level security;
revoke all on public.notebook_covers from anon;
grant select, insert, update, delete on public.notebook_covers to authenticated;
create policy notebook_covers_owner on public.notebook_covers
for all to authenticated
using (user_id = (select auth.uid()) and exists (select 1 from public.folders f where f.id = folder_id and f.user_id = (select auth.uid())))
with check (user_id = (select auth.uid()) and exists (select 1 from public.folders f where f.id = folder_id and f.user_id = (select auth.uid())));
