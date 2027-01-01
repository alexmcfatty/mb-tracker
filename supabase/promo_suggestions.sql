-- Run once in the Supabase SQL editor (after bookies.sql and promo_routine.sql).
-- Suggested promos for the coaches, worked out from the promo bets students logged in the last 12 weeks: which bookie, which day,
-- which kind of promo, and how many one account usually gets. Coaches say yes or no to each one (Stats > Bookie list > To decide).
-- It only reads bets and gives back totals, never a student or an account. Students can't call it. Worked out fresh each time,
-- so there's nothing to refresh.

alter table public.bookies add column if not exists top_line text check (length(top_line) <= 300);   -- general row only: the line above the list

-- What a coach said no to, so it isn't suggested again
create table if not exists public.promo_no (
  key text primary key check (length(key) <= 200),
  by  text,
  at  timestamptz not null default now()
);
alter table public.promo_no enable row level security;
revoke all on public.promo_no from public, anon, authenticated;
grant select, insert, delete on public.promo_no to authenticated;
grant all on public.promo_no to service_role;
drop policy if exists "coaches manage promo no" on public.promo_no;
create policy "coaches manage promo no" on public.promo_no
  for all to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()));

-- "Sportsbet" and "sports", "MintBet" and "mint": the same bookie
create or replace function public.bookie_key(n text) returns text language sql immutable set search_path = '' as
$$ select case k when 'deluxe' then 'betdeluxe' when 'betdelux' then 'betdeluxe' else k end
   from (select regexp_replace(regexp_replace(lower(coalesce(n,'')), '[^a-z0-9]', '', 'g'), '(?<=.{3})bets?$', '') k) x $$;

create or replace function public.promo_suggestions() returns table(bookie text, kind text, sport text, day int, usual int, steady boolean, enough boolean, days_logged int, dates int, accounts int, top int[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_coach() then raise exception 'coaches only' using errcode = '42501'; end if;
  return query
  with today as (select (now() at time zone 'Australia/Sydney')::date t),
  b as (   -- one line per promo bet
    select r.user_id u, r.data->>'bookieId' bk, r.data->>'promoId' pid, (r.data->>'date')::date d
    from public.tracker_rows r, today
    where r.kind = 'bets' and not r.deleted and coalesce(r.data->>'deleted', '') <> 'true' and r.data->>'betCategory' = 'promo'
      and case when r.data->>'date' ~ '^20(?!28|32|36)\d\d-02-29$' then false when r.data->>'date' ~ '^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d)$' or r.data->>'date' ~ '^20\d\d-(0[13-9]|1[0-2])-30$' or r.data->>'date' ~ '^20\d\d-(0[13578]|1[02])-31$'
          then (r.data->>'date')::date > t - 84 and (r.data->>'date')::date <= t else false end),
  n as (   -- its bookie, without the initials people put before or after it, and what kind of promo it was
    select b.u, b.bk, b.d, lower(coalesce(p.data->>'name', '')) p,
      public.bookie_key(regexp_replace(regexp_replace(lower(coalesce(k.data->>'name', '')), '\s*-?\s+[a-z]{1,2}$', ''), '^[a-z]{2}\s+(?!you)', '')) k
    from b left join public.tracker_rows p on p.user_id = b.u and p.kind = 'promos' and p.id = b.pid
           left join public.tracker_rows k on k.user_id = b.u and k.kind = 'bookies' and k.id = b.bk),
  f as (
    select n.u, n.bk, n.d, n.k,
      case when p ~ 'free hit' then 'Free hit' when p ~ 'mega ?boost' then 'Megaboost' when p ~ '1 fail|rebound' then 'Multi, 1 leg fails'
        when p ~ 'cash ?back' then 'Cash back 2nd or 3rd' when p ~ '2(nd)?\D.*4th' then 'Money back 2nd, 3rd or 4th' when p ~ '2nd.*3rd|2/3' then 'Money back 2nd or 3rd'
        when p ~ '2nd|top 2' then 'Money back 2nd' when p ~ 'bonus boost|25%.*bonus' then '25% bonus boost' when p ~ 'double' then 'Double winnings'
        when p ~ 'boost|pump' then 'Boosted odds' end kd,
      case when p ~ '\(g\)|dog|grey' then 'Greyhounds' when p ~ 'harness|trot' then 'Harness' when p ~ '\mnrl' then 'NRL' when p ~ '\mafl' then 'AFL' when p ~ '\mnba' then 'NBA' when p ~ '\mnfl' then 'NFL'
        when p ~ '2nd|2/3|\(h\)|horse|gallop' and p !~ 'free hit' then 'Horses' end sp
    from n),
  c as (select f.u, f.bk, f.d, f.k, f.kd, f.sp, count(*)::int c from f where f.kd is not null group by 1, 2, 3, 4, 5, 6),   -- how many one account used that day
  e as (select c.*, extract(isodow from c.d)::int w, count(*) over (partition by c.k, c.kd, c.sp, extract(isodow from c.d), c.c) same from c),
  g as (
    select e.k, e.kd, e.sp, e.w, count(*)::int ad, count(distinct e.d)::int dt, count(distinct (e.u, e.bk))::int ac, count(distinct e.u)::int us,
      array_agg(e.c order by e.c desc) cs, array_agg(distinct e.c) filter (where e.same >= 3) reps
    from e group by 1, 2, 3, 4),
  h as (   -- the biggest number that three days agree on, unless the three best days were more than double it
    select g.*, (select max(x) from unnest(g.reps) x where x * 2 >= g.cs[3]) rep from g)
  select o.name, h.kd, h.sp, h.w, coalesce(h.rep, h.cs[3], h.cs[1]), h.rep is not null,
    h.ad >= 3 and h.dt >= 2 and (h.us >= 2 or h.dt >= 4), h.ad, h.dt, h.ac, h.cs[1:3]
  from h join public.bookies o on public.bookie_key(o.name) = h.k and not o.general
  order by 1, 2, 3, 4;
end $$;
revoke all on function public.promo_suggestions() from public, anon;
grant execute on function public.promo_suggestions() to authenticated;
