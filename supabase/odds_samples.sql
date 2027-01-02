-- One saved answer of each kind from the odds feed, for testing the paid screens on real prices.
-- Written once by the odds-feed function (takeSamples). No student data. Nothing but the function (service role) can reach it.
-- Put a row called 'odds_sample' in coach_settings to ask for a set. Empty the table once the tests are done.
create table if not exists public.odds_samples (
  id bigint generated always as identity primary key,
  name text not null, at timestamptz not null default now(), body jsonb
);
alter table public.odds_samples enable row level security;
revoke all on public.odds_samples from public, anon, authenticated;
grant select, insert, delete on public.odds_samples to service_role;
