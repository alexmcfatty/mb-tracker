-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Small shared settings for the coach dashboard: goals, and which students are left out
-- of the "money made" figures. Only people listed in coach_users can read or change this.

create table if not exists public.coach_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.coach_settings enable row level security;

drop policy if exists "coaches manage settings" on public.coach_settings;
create policy "coaches manage settings" on public.coach_settings
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 for now.
select count(*) as settings from public.coach_settings;
