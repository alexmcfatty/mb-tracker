-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Pipeline for the coach dashboard: one row per person who has joined, with their payment
-- and onboarding checklist. Names, emails and payment amounts live here in Supabase,
-- never in the repo. Only people listed in coach_users can read or change this table.

create table if not exists public.pipeline (
  id             uuid primary key default gen_random_uuid(),
  lead_id        uuid unique,                 -- the lead this came from (null if added by hand)
  name           text not null,
  email          text unique,                 -- always stored lower case; matches them to their student login
  joined_date    date not null default current_date,
  paid           boolean not null default false,
  paid_amount    numeric(10,2),
  paid_date      date,
  form_filled    boolean not null default false,  -- onboarding form
  welcome_sent   boolean not null default false,  -- welcome email with login
  telegram_added boolean not null default false,
  call_done      boolean not null default false,  -- onboarding call
  notes          text,
  created_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.pipeline enable row level security;

drop policy if exists "coaches manage pipeline" on public.pipeline;
create policy "coaches manage pipeline" on public.pipeline
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 for now.
select count(*) as pipeline_rows from public.pipeline;
