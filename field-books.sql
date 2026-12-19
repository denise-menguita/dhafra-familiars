-- Run once in Supabase SQL Editor. Existing discoveries are not altered.
begin;
create table if not exists public.field_books (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  book jsonb not null check (jsonb_typeof(book) = 'object' and octet_length(book::text) <= 200000)
);
alter table public.field_books enable row level security;
revoke all on public.field_books from public, anon, authenticated;
grant select, insert, update on public.field_books to authenticated;
drop policy if exists own_book on public.field_books;
create policy own_book on public.field_books for all to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
commit;
