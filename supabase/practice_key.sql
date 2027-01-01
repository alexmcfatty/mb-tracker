-- Run once in the Supabase SQL editor. Safe to run again.
-- The practice bookie and exchange page (learn-practice.js) teaches the course and this repo is public, so it is committed
-- scrambled, as learn-practice.bin. This row is what unscrambles it. Never put the value in any file here.
-- Nothing here reads or changes student data.
create table if not exists public.practice_key (
  id  text primary key,
  key text not null
);
alter table public.practice_key enable row level security;
-- Signed-in accounts that aren't on the free course. plan = 'free' is set by the server, not by the person.
drop policy if exists "students open practice" on public.practice_key;
create policy "students open practice" on public.practice_key
  for select to authenticated using (coalesce(auth.jwt()->'app_metadata'->>'plan','')<>'free');
