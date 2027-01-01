-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- The bookie list: what each bookie has, a rating out of 5, why to join, how to sign up and how to look after the account.
-- Coaches fill it in from the coach dashboard (Stats > Bookie list). Paying students read only the ones switched on.
-- Two new tables, nothing else changes. What was found in research sits in its own table, because students can read
-- every column of a bookie that is switched on.

create table if not exists public.bookies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 40),
  general     boolean not null default false,            -- the one entry that applies to every bookie
  stars       smallint check (stars between 1 and 5),    -- empty = not rated yet
  status      text not null default 'open' check (status in ('open','closed','unsure')),
  website     text check (website ~ '^https://' and length(website) <= 200),
  app_only    boolean not null default false,
  has         text check (length(has) <= 2000),          -- promos and deposit matches, in words
  why         text check (length(why) <= 2000),
  signup      text check (length(signup) <= 2000),
  care        text check (length(care) <= 2000),
  expiry      text check (length(expiry) <= 80),         -- how long bonus bets last
  min_runners text check (length(min_runners) <= 80),
  owner       text check (length(owner) <= 120),         -- same company as
  sort        smallint not null default 500,             -- coach's filling-in order, most used bookies first
  checked_at  timestamptz,                               -- empty = no coach has saved it yet
  live        boolean not null default false,            -- false = only coaches see it
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists bookies_name on public.bookies (lower(btrim(name)));
create unique index if not exists bookies_one_general on public.bookies (general) where general;

create table if not exists public.bookie_research (
  bookie_id uuid primary key references public.bookies(id) on delete cascade,
  found     text not null,
  sources   text[] not null default '{}'
);

alter table public.bookies enable row level security;
alter table public.bookie_research enable row level security;
revoke all on public.bookies, public.bookie_research from public, anon, authenticated;
grant select, insert, update, delete on public.bookies, public.bookie_research to authenticated;
grant all on public.bookies, public.bookie_research to service_role;

drop policy if exists "coaches manage bookies" on public.bookies;
create policy "coaches manage bookies" on public.bookies
  for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()));

-- Free walkthrough accounts carry plan = free, which only the server can set.
drop policy if exists "students read live bookies" on public.bookies;
create policy "students read live bookies" on public.bookies
  for select to authenticated
  using (live and coalesce(auth.jwt() -> 'app_metadata' ->> 'plan', '') <> 'free');

drop policy if exists "coaches manage bookie research" on public.bookie_research;
create policy "coaches manage bookie research" on public.bookie_research
  for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()));

-- Check: both should return 0 for now.
select (select count(*) from public.bookies) as bookies, (select count(*) from public.bookie_research) as research;
