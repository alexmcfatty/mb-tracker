-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Free accounts. The course wording is stored here, not in the public repo.

-- The course content, one row (id 'main'). Signed-in users can read it; only coaches can change it.
create table if not exists public.free_course (
  id         text primary key,
  content    jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.free_course enable row level security;
drop policy if exists "signed in can read course" on public.free_course;
create policy "signed in can read course" on public.free_course
  for select to authenticated using (true);
drop policy if exists "coaches manage course" on public.free_course;
create policy "coaches manage course" on public.free_course
  for all to authenticated using (public.is_coach()) with check (public.is_coach());

-- Which accounts are free, so the coach dashboard keeps them out of student figures.
-- Written by the Edge Functions; coaches can read it.
create table if not exists public.free_users (
  user_id    uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.free_users enable row level security;
drop policy if exists "coaches read free users" on public.free_users;
create policy "coaches read free users" on public.free_users
  for select to authenticated using (public.is_coach());

-- Email of each free account, so a coach can approve a sign-up from the Leads tab
alter table public.free_users add column if not exists email text;

select (select count(*) from public.free_course) as course_rows, (select count(*) from public.free_users) as free_accounts;
