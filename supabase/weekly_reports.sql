-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- One row per student per week: the Sunday write-up for coaches about how they're tracking on their checkpoint.
-- Coaches only. Students can never read or write this table.

create table if not exists public.weekly_reports (
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_of    date not null,                       -- the Sunday the report was written
  checkpoint int,                                 -- checkpoint the student was on
  verdict    text not null check (verdict in ('ready','not_yet','check_in')),
  summary    text not null,                       -- the short write-up coaches read
  details    jsonb not null default '{}'::jsonb,  -- numbers behind it (profit, bets, rule breaches, concepts)
  created_at timestamptz not null default now(),
  primary key (user_id, week_of)
);

alter table public.weekly_reports enable row level security;

drop policy if exists "coaches manage weekly reports" on public.weekly_reports;
create policy "coaches manage weekly reports" on public.weekly_reports
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());
