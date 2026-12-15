create table public.discoveries (
  user_id uuid not null references auth.users(id) on delete cascade,
  animal_id text not null,
  discovered_at timestamptz not null default now(),
  primary key (user_id, animal_id)
);
alter table public.discoveries enable row level security;
grant select, insert, delete on public.discoveries to authenticated;
create policy "Read own discoveries" on public.discoveries for select to authenticated using (auth.uid() = user_id);
create policy "Insert own discoveries" on public.discoveries for insert to authenticated with check (auth.uid() = user_id);
create policy "Delete own discoveries" on public.discoveries for delete to authenticated using (auth.uid() = user_id);
