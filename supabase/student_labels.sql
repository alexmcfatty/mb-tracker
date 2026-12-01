-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Coach-only labels on each student: test account (left out of Stats), which coach owns them,
-- and a status (Active / Paused / Refunded / Dropped). Students can't read or change this.

create table if not exists public.student_labels (
  user_id     uuid primary key,
  is_test     boolean not null default false,
  status      text not null default 'Active',
  coach_email text,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

alter table public.student_labels enable row level security;

drop policy if exists "coaches manage student labels" on public.student_labels;
create policy "coaches manage student labels" on public.student_labels
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 for now.
select count(*) as labels from public.student_labels;
