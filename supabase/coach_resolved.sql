-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Flags a coach has marked resolved on the coach dashboard, shared between coaches.
-- Only people listed in coach_users can read or change this table.

create table if not exists public.coach_resolved (
  user_id     uuid not null,
  flag_key    text not null,
  resolved_at timestamptz not null default now(),
  resolved_by text,
  primary key (user_id, flag_key)
);

alter table public.coach_resolved enable row level security;

drop policy if exists "coaches manage resolved flags" on public.coach_resolved;
create policy "coaches manage resolved flags" on public.coach_resolved
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 for now.
select count(*) as resolved from public.coach_resolved;
