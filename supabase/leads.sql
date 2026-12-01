-- Run once in the Supabase SQL editor.
-- Leads for the coach dashboard "Leads" page. Names and phone numbers live here in Supabase,
-- never in the repo. Only people listed in coach_users can read or change this table.

-- True when the signed-in user is a coach. SECURITY DEFINER so students can't be let in by
-- any quirk of who can read coach_users itself.
create or replace function public.is_coach()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.coach_users c
    where lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_coach() from public;
grant execute on function public.is_coach() to authenticated;

create table if not exists public.leads (
  id          uuid primary key default gen_random_uuid(),
  lead_date   date not null default current_date,
  name        text not null,
  email       text,
  phone       text,
  source      text,                      -- Instagram, TikTok, Referral, Facebook, Other
  status      text not null default 'New', -- New, Call booked, Call done, Joined, Not interested
  sales_call  boolean not null default false,
  call_link   text,
  notes       text,
  date_joined date,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.leads enable row level security;

drop policy if exists "coaches manage leads" on public.leads;
create policy "coaches manage leads" on public.leads
  for all to authenticated
  using (public.is_coach())
  with check (public.is_coach());

-- Check: should return 0 rows now (and your coach login can add rows from the dashboard).
select count(*) as leads from public.leads;
