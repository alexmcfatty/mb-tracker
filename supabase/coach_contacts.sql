-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Remembers when a coach last got in touch with each student, so the "Needs attention"
-- list on the coach dashboard hides them for a few days. Shared between coaches.
-- Only people listed in coach_users can read or change this table.

create table if not exists public.coach_contacts (
  user_id      uuid primary key,
  contacted_at timestamptz not null default now(),
  contacted_by text
);

alter table public.coach_contacts enable row level security;

drop policy if exists "coaches manage contacts" on public.coach_contacts;
create policy "coaches manage contacts" on public.coach_contacts
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 for now.
select count(*) as contacts from public.coach_contacts;
