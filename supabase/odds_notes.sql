-- The Odds tab's record of good prices: which bookie, what kind of bet, which day and how long before the start.
-- Written by the odds-feed function each time prices are read, and read back by { patterns: true } (coaches only).
-- Holds no student data and no names of people who bet. Nothing but the function (service role) can reach it.
create table if not exists public.odds_finds (
  key text not null,              -- game, bet and bookie
  dow smallint not null,          -- day it was seen, Sydney time, 1 = Monday
  bucket smallint not null,       -- hours before the start, from: 0, 3, 12, 24, 48 or 96
  sport text not null, book text not null, kind text not null, stat text not null default '',
  n integer not null default 1,   -- times seen
  edge real not null,             -- the biggest edge seen, as a fraction
  first_at timestamptz not null, last_at timestamptz not null, start_at timestamptz not null,
  primary key (key, dow, bucket)
);
create index if not exists odds_finds_start on public.odds_finds (start_at);
create table if not exists public.odds_looks (
  day date not null, bucket smallint not null, sport text not null, kind text not null,
  n integer not null default 0,   -- games checked, counted each time
  primary key (day, bucket, sport, kind)
);
-- What was seen first in each stretch of time, and the fair price the game closed at, to see if early prices are really better
alter table public.odds_finds add column if not exists price real, add column if not exists fair real, add column if not exists money real,
  add column if not exists close_fair real, add column if not exists closed_at timestamptz;
alter table public.odds_finds enable row level security;
alter table public.odds_looks enable row level security;
revoke all on public.odds_finds, public.odds_looks from public, anon, authenticated;
grant select, insert, update, delete on public.odds_finds, public.odds_looks to service_role;

create or replace function public.odds_note(p_sport text, p_at timestamptz, p_finds jsonb, p_looks jsonb) returns void
language plpgsql set search_path = '' as $$
declare d date := (p_at at time zone 'Australia/Sydney')::date;
begin
  insert into public.odds_looks (day, bucket, sport, kind, n)
  select d, (x->>'bucket')::smallint, p_sport, x->>'kind', (x->>'n')::int from jsonb_array_elements(p_looks) x
  on conflict (day, bucket, sport, kind) do update set n = public.odds_looks.n + excluded.n;
  insert into public.odds_finds (key, dow, bucket, sport, book, kind, stat, edge, first_at, last_at, start_at, price, fair, money)
  select distinct on (x->>'key') x->>'key', extract(isodow from d)::smallint, (x->>'bucket')::smallint, p_sport, x->>'book', x->>'kind', coalesce(x->>'stat', ''), (x->>'edge')::real, p_at, p_at, (x->>'start')::timestamptz, (x->>'price')::real, (x->>'fair')::real, (x->>'money')::real
  from jsonb_array_elements(p_finds) x order by x->>'key', (x->>'edge')::real desc
  on conflict (key, dow, bucket) do update set n = public.odds_finds.n + 1, edge = greatest(public.odds_finds.edge, excluded.edge), last_at = greatest(public.odds_finds.last_at, excluded.last_at);
end $$;

-- Games that have started and still need their closing prices: the soonest first, a few at a time
create or replace function public.odds_due() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(g), '[]') from (
    select split_part(key, ':', 1) as event, jsonb_agg(distinct split_part(split_part(key, ':', 2), '|', 1)) as bases
    from public.odds_finds where start_at between now() - interval '3 days' and now() - interval '10 minutes' and closed_at is null and price is not null
    group by 1 order by min(start_at) limit 8) g;
$$;
-- p_close: {"market|player|line:side": fair odds at the close}. A bet whose line was gone by then is marked as checked, with no closing price.
create or replace function public.odds_closed(p_event text, p_close jsonb) returns void
language sql set search_path = '' as $$
  update public.odds_finds set closed_at = now(), close_fair = (p_close ->> regexp_replace(key, '^[^:]+:(.*):[^:]+$', '\1'))::real
  where starts_with(key, p_event || ':') and start_at between now() - interval '4 days' and now() and closed_at is null;
$$;

-- The last 12 weeks, added up. "repeats" is one row for each bookie, sport and kind of bet.
create or replace function public.odds_patterns() returns jsonb
language sql stable set search_path = '' as $$
  with f as (select * from public.odds_finds where first_at > now() - interval '84 days'),
  b as (select key, min(sport) sport, min(book) book, min(kind) kind, min(stat) stat, max(edge) edge, min(first_at) first_at, max(last_at) last_at from f group by key),
  l as (select * from public.odds_looks where day > current_date - 84)
  select jsonb_build_object(
    'since', (select min(day) from l), 'days', (select count(distinct day) from l), 'bets', (select count(*) from b),
    'weeks', (select count(distinct date_trunc('week', day)) from l),
    'repeats', coalesce((select jsonb_agg(r order by r.weeks desc, r.bets desc) from (
      select sport, book, kind, stat, count(*) bets, count(distinct date_trunc('week', first_at at time zone 'Australia/Sydney')) weeks, round(avg(edge)::numeric, 4) edge,
        round((percentile_cont(0.5) within group (order by extract(epoch from last_at - first_at) / 60))::numeric) mins
      from b group by 1, 2, 3, 4 having count(*) >= 3 order by 6 desc, 5 desc limit 60) r), '[]'),
    'times', coalesce((select jsonb_agg(t) from (
      select l2.sport, l2.kind, l2.dow, l2.bucket, l2.looks, coalesce(f2.finds, 0) finds
      from (select sport, kind, extract(isodow from day)::int dow, bucket, sum(n) looks from l group by 1, 2, 3, 4) l2
      left join (select sport, kind, dow, bucket, sum(n) finds from f group by 1, 2, 3, 4) f2 using (sport, kind, dow, bucket)) t), '[]'),
    -- seen: the edge when it was found. held: the same price against the closing fair price
    'ahead', coalesce((select jsonb_agg(a) from (
      select sport, kind, bucket, count(*) bets, count(distinct split_part(key, ':', 1)) games, round(sum(price / fair - 1)::numeric, 4) seen,
        round(sum(price / close_fair - 1)::numeric, 4) held, count(*) filter (where price > close_fair) beat
      from f where close_fair > 1 and price > 1 and fair > 1 group by 1, 2, 3) a), '[]'),
    -- the same, for each bookie. A bet found again closer to the start counts once, at its first price
    'books', coalesce((select jsonb_agg(k) from (
      select book, kind, count(*) bets, round(sum(price / close_fair - 1)::numeric, 4) held, count(*) filter (where price > close_fair) beat
      from (select distinct on (key) * from f where close_fair > 1 and price > 1 order by key, first_at) o group by 1, 2) k), '[]'));
$$;
revoke all on function public.odds_note(text, timestamptz, jsonb, jsonb), public.odds_patterns(), public.odds_due(), public.odds_closed(text, jsonb) from public, anon, authenticated;
grant execute on function public.odds_note(text, timestamptz, jsonb, jsonb), public.odds_patterns(), public.odds_due(), public.odds_closed(text, jsonb) to service_role;
