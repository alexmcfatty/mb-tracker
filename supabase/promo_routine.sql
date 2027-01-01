-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- The promos each bookie normally runs, and on which days. Coaches write the list in the coach dashboard
-- (Stats > Weekly promos). Paying students read only the ones switched on. One new table, nothing else changes.

create table if not exists public.promo_routine (
  id         uuid primary key default gen_random_uuid(),
  bookie     text not null check (length(btrim(bookie)) between 1 and 40),
  promo      text not null check (length(btrim(promo)) between 1 and 80),
  days       smallint[] not null default '{}' check (days <@ array[1,2,3,4,5,6,7]::smallint[]), -- 1 = Monday. Empty = the day changes
  sport      text check (length(sport) <= 40),
  app_only   boolean not null default false,
  max_stake  numeric check (max_stake > 0),
  ev         numeric check (ev between 0 and 100),       -- usual EV, % of the stake
  from_month smallint check (from_month between 1 and 12), -- season, both or neither. 9 to 2 runs over new year
  to_month   smallint check (to_month between 1 and 12),
  note       text check (length(note) <= 400),
  source     text check (length(source) <= 200),         -- where the entry came from, shown on the coach dashboard only
  live       boolean not null default false,             -- false = only coaches see it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  check ((from_month is null) = (to_month is null))
);

alter table public.promo_routine enable row level security;
revoke all on public.promo_routine from public, anon, authenticated;
grant select, insert, update, delete on public.promo_routine to authenticated;
grant all on public.promo_routine to service_role;

drop policy if exists "coaches manage promos" on public.promo_routine;
create policy "coaches manage promos" on public.promo_routine
  for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()));

-- Free walkthrough accounts carry plan = free, which only the server can set.
drop policy if exists "students read live promos" on public.promo_routine;
create policy "students read live promos" on public.promo_routine
  for select to authenticated
  using (live and coalesce(auth.jwt() -> 'app_metadata' ->> 'plan', '') <> 'free');

-- Check: should return 0 for now.
select count(*) as promos from public.promo_routine;
