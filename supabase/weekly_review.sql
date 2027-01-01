-- Sunday student reviews, run online by Claude (replaces the task on Alex's Mac).
-- The review schema is not exposed by the API, so the website, students and visitors can't call either function.
-- facts() only reads. save() can write to weekly_reports and nothing else. Neither touches user_data.
create schema if not exists review;
revoke all on schema review from public;

-- One row per student the dashboard counts, with the same profit and EV formulas as coach/index.html (buildStudent).
-- week_of is the Sunday just gone (or today, if it is Sunday in Sydney), unless as_of names another one.
create or replace function review.facts(as_of date default null) returns setof jsonb
language sql stable set search_path = '' as $fn$
select to_jsonb(r) from (
with p as (select coalesce(as_of, (now() at time zone 'Australia/Sydney')::date - extract(dow from now() at time zone 'Australia/Sydney')::int) as sun),
stu as (
  select u.user_id, u.data d, u.updated_at, a.email, a.raw_user_meta_data meta
  from public.user_data u join auth.users a on a.id=u.user_id
  where not exists (select 1 from public.coach_users c where lower(c.email)=lower(a.email))
    and not exists (select 1 from public.free_users f where f.user_id=u.user_id)
    and not exists (select 1 from public.student_labels l where l.user_id=u.user_id and l.is_test)
    and not exists (select 1 from public.coach_settings s where s.key='not_counted' and s.value ? u.user_id::text)
),
sug(k,v) as (values ('2nd 3rd back',12),('money back 2nd 3rd',12),('2nd 3rd',12),('2nd back',5),('money back 2nd',5),('double winnings',25),('25% bonus boost',5),('bonus boost',5),('dogs boost',3),('horse boost',3),('trots boost',3),('sports boost',3),('3 leg 1 fail',25),('free hit',60),('2 leg free hit',55),('365 megaboost',30),('megaboost',30),('money back',12),('boost',3),('insurance',8),('reload',8),('sign up',8),('bonus bet',8),('free bet',8)),
b as (
  select s.user_id, x->>'id' id, coalesce(x->>'betCategory','promo') cat, x->>'result' res, nullif(left(x->>'date',10),'')::date dt, x->>'createdAt' cr,
    nullif(x->>'fixedOdds','')::numeric o, nullif(x->>'bsp','')::numeric bsp, coalesce(nullif(x->>'stake','')::numeric,0) st,
    coalesce((select k->>'name' from jsonb_array_elements(s.d->'bookies') k where k->>'id'=x->>'bookieId' limit 1),'(removed bookie)') bk,
    pr.name prname, pr.mode, coalesce(pr.ev,(select nullif(v,0) from sug where lower(trim(pr.name)) ~~ ('%'||replace(k,'%','\%')||'%') order by length(k) desc limit 1),nullif(s.d#>>'{settings,promoEvPct}','')::numeric,8) evp
  from stu s cross join p cross join lateral jsonb_array_elements(coalesce(s.d->'bets','[]')) x
  left join lateral (select q->>'name' name, q->>'evMode' mode, nullif(q->>'ev','')::numeric ev from jsonb_array_elements(coalesce(s.d->'promos','[]')) q where q->>'id'=x->>'promoId' limit 1) pr on true
  where coalesce((x->>'deleted')::boolean,false)=false and (x->>'date' is null or x->>'date'='' or left(x->>'date',10)::date<=p.sun)
),
b2 as (select b.*, case when res='Win' then (o-1)*st when res='Loss' then case when cat='bonus' then 0 else -st end when res='Bonus' then -st else 0 end pnl,
    case when res='Void' then 0 when cat='non-promo' or mode='formula' then case when o>0 and bsp>0 then (o/bsp-1)*st else 0 end else evp/100*st end ev,
    dt>(select sun from p)-7 wk from b),
n as (
  select s.user_id, x->>'result' res, coalesce(x->>'sourceType','promo') src, coalesce(x->>'result'='Cleared' and (x->>'notLogged')::boolean,false) nl, coalesce(nullif(x->>'bonusAmount','')::numeric,0) amt,
    nullif(x->>'fixedOdds','')::numeric o, nullif(x->>'layOdds','')::numeric lo, nullif(x->>'layStake','')::numeric ls,
    ((x->>'createdAt')::timestamptz at time zone 'Australia/Sydney')::date cd, (coalesce(x->>'updatedAt',x->>'createdAt')::timestamptz at time zone 'Australia/Sydney')::date ud,
    coalesce((select k->>'name' from jsonb_array_elements(s.d->'bookies') k where k->>'id'=x->>'bookieId' limit 1),'(removed bookie)') bk
  from stu s cross join p cross join lateral jsonb_array_elements(coalesce(s.d->'bonuses','[]')) x
  where coalesce((x->>'deleted')::boolean,false)=false and x->>'result'<>'split' and ((x->>'createdAt') is null or ((x->>'createdAt')::timestamptz at time zone 'Australia/Sydney')::date<=p.sun)
),
n2 as (select n.*, case when ls<>0 and lo<>0 then case when res='Win' and o<>0 then round((o-1)*amt-ls*(lo-1),2) when res='Loss' then round(ls*0.9,2) else 0 end when res='Win' and o<>0 then (o-1)*amt else 0 end pnl,
    cd>(select sun from p)-7 wk, ud>(select sun from p)-7 and ud<=(select sun from p) and res<>'Pending' rwk from n),
ext as (select user_id, sum(pnl)/nullif(sum(amt),0)*100 x from n2 where res not in ('Pending','Cleared') group by 1)
select s.user_id, (select sun from p) week_of,
  coalesce(nullif(s.meta->>'display_name',''),nullif(s.meta->>'full_name',''),(select q.name from public.pipeline q where lower(q.email)=lower(s.email) limit 1),initcap(split_part(s.email,'@',1))) as name,
  coalesce((s.d#>>'{settings,checkpoint}')::int,1) checkpoint, coalesce((s.d#>>'{settings,cpDone}')::boolean,false) finished,
  (select (select sun from p)-min(joined_date)::date from public.pipeline q where lower(q.email)=lower(s.email)) as day,
  (s.updated_at at time zone 'Australia/Sydney')::date last_sync, s.d#>>'{settings,kellyBank}' bank_setting,
  round(coalesce((select sum(pnl) from b2 where user_id=s.user_id),0)+coalesce((select sum(pnl) from n2 where user_id=s.user_id and res<>'Pending'),0)
    +coalesce((select sum(nullif(a->>'amount','')::numeric) from jsonb_array_elements(coalesce(s.d->'adj','[]')) a),0)+coalesce(nullif(s.d#>>'{settings,profitOffset}','')::numeric,0),2) profit,
  round(coalesce((select sum(ev) from b2 where user_id=s.user_id),0)+coalesce((select sum(amt*greatest(0,coalesce((select x from ext where ext.user_id=s.user_id),80)-case when nl then 5 else 0 end)) from n2 where user_id=s.user_id and src='deposit_match'),0)/100,2) ev,
  round((select x from ext where ext.user_id=s.user_id),1) conversion_pct,
  (select max(dt) from b2 where user_id=s.user_id) last_bet, (select (select sun from p)-max(dt) from b2 where user_id=s.user_id) idle_days,
  (select count(*) from b2 where user_id=s.user_id) bets_total, (select count(*) from b2 where user_id=s.user_id and wk) bets_week, (select count(*) from n2 where user_id=s.user_id and wk) bonuses_week,
  (select jsonb_agg(jsonb_build_object('cat',cat,'bookie',bk,'odds',o,'stake',st)) from b2 where user_id=s.user_id and wk and res<>'Void' and cat<>'bonus' and (o<1.7 or o>4.5)) week_odds_outside_1_70_to_4_50,
  (select mode() within group (order by st) from b2 where user_id=s.user_id and cat='promo') usual_promo_stake,
  (select jsonb_build_object('n',count(*),'no_bsp',count(*) filter (where bsp is null and res not in ('Pending')),'avg_pct_of_bsp',round(avg(o/nullif(bsp,0))*100,1),'below_95',count(*) filter (where o/nullif(bsp,0)<0.95)) from b2 where user_id=s.user_id and cat='non-promo' and res<>'Void' and wk) nonpromo_week,
  (select jsonb_build_object('n',count(*),'no_bsp',count(*) filter (where bsp is null and res not in ('Pending')),'avg_pct_of_bsp',round(avg(o/nullif(bsp,0))*100,1),'avg_before_this_week',round(avg(o/nullif(bsp,0)) filter (where not wk)*100,1)) from b2 where user_id=s.user_id and cat='non-promo' and res<>'Void') nonpromo_all,
  (select jsonb_agg(to_jsonb(q)-'user_id' order by promos desc) from (select bk, count(*) filter (where cat='promo') promos, count(*) filter (where cat='non-promo') nonpromos, count(*) filter (where cat='promo' and wk) promos_week, count(*) filter (where cat='non-promo' and wk) nonpromos_week, min(dt) first_bet, (array_agg(cat order by dt,cr))[1:2] first_two from b2 where user_id=s.user_id and res<>'Void' group by bk) q) by_bookie,
  (select jsonb_agg(to_jsonb(q) order by day desc) from (select dt as day, bk, count(*) promos from b2 where user_id=s.user_id and cat='promo' and res<>'Void' and extract(dow from dt)=6 and dt>(select sun from p)-29 group by 1,2) q) saturdays_last_4_weeks,
  (select jsonb_agg(to_jsonb(q)) from (select coalesce(prname,'?') promo, count(*) n, count(*) filter (where wk) wk, max(st) max_stake from b2 where user_id=s.user_id and cat='promo' and res<>'Void' group by 1 order by 2 desc) q) promo_types,
  (select jsonb_agg(to_jsonb(q)) from (select src, count(*) n, sum(amt) face, count(*) filter (where res='Pending') pending, count(*) filter (where res not in ('Pending','Cleared')) resolved, count(*) filter (where res not in ('Pending','Cleared') and (ls>0 or lo>0)) laid, sum(amt) filter (where res not in ('Pending','Cleared') and (ls>0 or lo>0)) laid_face, count(*) filter (where res='Cleared') not_logged from n2 where user_id=s.user_id group by 1) q) bonus_totals,
  (select jsonb_agg(jsonb_build_object('src',src,'amt',amt,'lay_odds',lo,'conversion_pct',round(ls*0.9/nullif(amt,0)*100,0),'laid',coalesce(ls>0 or lo>0,false))) from n2 where user_id=s.user_id and rwk and res<>'Cleared') bonuses_resolved_week,
  (select jsonb_agg(jsonb_build_object('src',src,'amt',amt,'bookie',bk,'since',cd)) from n2 where user_id=s.user_id and res='Pending') bonuses_pending
from stu s order by checkpoint, s.user_id
) r
$fn$;

-- Saves the finished reviews. All or nothing: one bad row and nothing is written.
create or replace function review.save(reports jsonb) returns int
language plpgsql set search_path = '' as $fn$
declare r jsonb; f jsonb; n int := 0; want int;
begin
  select count(*) into want from review.facts();
  if jsonb_array_length(reports) <> want then raise exception 'Expected % reviews, got %', want, jsonb_array_length(reports); end if;
  for r in select * from jsonb_array_elements(reports) loop
    select x into f from review.facts() x where x->>'user_id' = r->>'user_id';
    if f is null then raise exception 'Not a counted student: %', r->>'user_id'; end if;
    if coalesce(length(r->>'summary'),0) not between 40 and 1800 or r->>'summary' not like '%Coach action:%' then raise exception 'Bad summary for %', r->>'user_id'; end if;
    if coalesce(length(r->>'student_message'),0) not between 40 and 700 then raise exception 'Bad student message for %', r->>'user_id'; end if;
    insert into public.weekly_reports (user_id, week_of, checkpoint, verdict, summary, details)
    values ((r->>'user_id')::uuid, (f->>'week_of')::date, (f->>'checkpoint')::int, r->>'verdict', r->>'summary',
      jsonb_build_object('profit',f->'profit','ev',f->'ev','betsThisWeek',f->'bets_week','bonusesThisWeek',f->'bonuses_week','idleDays',f->'idle_days','day',f->'day',
        'breaches',coalesce(r->'breaches','[]'),'stuckConcepts','[]'::jsonb,'student_message',r->>'student_message'))
    on conflict (user_id, week_of) do update set checkpoint=excluded.checkpoint, verdict=excluded.verdict, summary=excluded.summary, details=excluded.details;
    n := n + 1;
  end loop;
  return n;
end $fn$;

revoke all on function review.facts(date), review.save(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname='supabase_read_only_user') then
    grant usage on schema review to supabase_read_only_user;
    grant execute on function review.facts(date) to supabase_read_only_user;
  end if;
end $$;
