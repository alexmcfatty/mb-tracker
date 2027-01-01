-- NOT RUN YET. Run once in the Supabase SQL editor, before deploying the odds-student function.
-- One shared copy of the odds for students, so the cost depends on how often prices are refreshed and not on how many
-- students are looking. Three new tables. Nothing about a student's bets is read or written.
-- Students start switched OFF. Coaches can always open it. To switch it on:
--   insert into public.coach_settings (key, value) values ('odds_students', '{"on":true}')
--   on conflict (key) do update set value = excluded.value, updated_at = now();

create table if not exists public.odds_shared (
  key        text primary key,                       -- "nba", or "nba:<game id>" for that game's players
  body       jsonb,
  read_at    timestamptz not null default 'epoch',   -- when the prices were last read from the feed
  asked_at   timestamptz not null default 'epoch'    -- when somebody last started a read, so only one runs at a time
);
create table if not exists public.odds_use (          -- how many new reads each student has caused today
  user_id uuid not null,
  day     date not null,
  n       int  not null default 0,
  primary key (user_id, day)
);
create table if not exists public.odds_spend (        -- feed credits used by students, by month (the feed resets on the 1st, UTC)
  month date primary key,
  used  int not null default 0
);
alter table public.odds_shared enable row level security;
alter table public.odds_use enable row level security;
alter table public.odds_spend enable row level security;
revoke all on public.odds_shared, public.odds_use, public.odds_spend from public, anon, authenticated;
grant all on public.odds_shared, public.odds_use, public.odds_spend to service_role;

-- Is the student's Odds tab open to whoever is signed in? Used only to show or hide the tab; the function checks again.
create or replace function public.odds_open()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'plan', '') <> 'free'
     and coalesce((select value ->> 'on' from public.coach_settings where key = 'odds_students'), '') = 'true';
$$;
revoke all on function public.odds_open() from public, anon;
grant execute on function public.odds_open() to authenticated;

-- One step, so a hundred students pressing at once still cause one read. Answers 'go' (read it now), 'wait' (someone else is),
-- 'student' (this person's limit for today) or 'month' (the students' share of the month is used).
create or replace function public.odds_claim(p_key text, p_user uuid, p_daily int, p_month int)
returns text language plpgsql security definer set search_path = '' as $$
declare mine int; d date := (now() at time zone 'Australia/Sydney')::date;
begin
  if coalesce((select used from public.odds_spend where month = date_trunc('month', now() at time zone 'UTC')::date), 0) >= p_month then return 'month'; end if;
  insert into public.odds_shared (key) values (p_key) on conflict (key) do nothing;
  update public.odds_shared set asked_at = now() where key = p_key and asked_at < now() - interval '30 seconds';
  if not found then return 'wait'; end if;
  insert into public.odds_use as u (user_id, day, n) values (p_user, d, 1)
    on conflict (user_id, day) do update set n = u.n + 1 where u.n < p_daily returning n into mine;
  if mine is null then update public.odds_shared set asked_at = now() - interval '31 seconds' where key = p_key; return 'student'; end if;
  return 'go';
end $$;

-- Keeps the new prices, adds up the cost, and clears out old rows.
create or replace function public.odds_keep(p_key text, p_body jsonb, p_cost int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_body is not null then update public.odds_shared set body = p_body, read_at = now() where key = p_key; end if;
  insert into public.odds_spend as s (month, used) values (date_trunc('month', now() at time zone 'UTC')::date, p_cost)
    on conflict (month) do update set used = s.used + excluded.used;
  delete from public.odds_shared where asked_at < now() - interval '2 days';
  delete from public.odds_use where day < current_date - 40;
end $$;
revoke all on function public.odds_claim(text, uuid, int, int), public.odds_keep(text, jsonb, int) from public, anon, authenticated;
grant execute on function public.odds_claim(text, uuid, int, int), public.odds_keep(text, jsonb, int) to service_role;
