-- SAVE EACH BET ON ITS OWN (step 1: test accounts only)
-- Today every student's tracker is one big value in user_data, sent whole on every save. Here each bet, bonus, balance and
-- setting is its own row, so a device sends and fetches only what changed.
--   tracker_accounts   which accounts use this, and a counter that goes up by one with every change to that account
--   tracker_rows       the current version of every item
--   tracker_history    every version that was replaced or refused, so nothing typed is ever lost
-- Nothing here reads or changes user_data unless tracker_copy_from_old() is run, by hand, for an account already listed in
-- tracker_accounts. An account that isn't listed can't use any of it.

create table if not exists public.tracker_accounts (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  mode     text not null default 'test' check (mode in ('test','copy','new')),   -- copy: user_data is still the real one
  seq      bigint not null default 0,
  added_at timestamptz not null default now()
);
create table if not exists public.tracker_rows (
  user_id    uuid not null references public.tracker_accounts(user_id) on delete cascade,
  kind       text not null check (kind in ('bets','bonuses','bookies','promos','npt','adj','txns','bankAccounts','bankTxns',
                                           'settings','balances','bankBals','btypes','agentProfile')),
  id         text not null check (length(id) between 1 and 100),
  data       jsonb,
  pos        double precision not null default 0,   -- keeps lists in the order they were made
  deleted    boolean not null default false,
  changed_at timestamptz,                            -- when the student changed it. Empty for old rows that never recorded one
  seq        bigint not null,                        -- the account's counter when this version was saved
  saved_at   timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists tracker_rows_seq_idx on public.tracker_rows (user_id, seq);
create table if not exists public.tracker_history (
  n          bigint generated always as identity primary key,
  user_id    uuid not null references public.tracker_accounts(user_id) on delete cascade,
  kind       text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null,
  changed_at timestamptz,
  seq        bigint,
  why        text not null,                          -- replaced | lost: an older change arrived after a newer one
  at         timestamptz not null default now()
);
create index if not exists tracker_history_idx on public.tracker_history (user_id, kind, id, n desc);

-- Students and coaches can read. Nobody writes to the tables directly: every change goes through tracker_save.
alter table public.tracker_accounts enable row level security;
alter table public.tracker_rows     enable row level security;
alter table public.tracker_history  enable row level security;
revoke all on public.tracker_accounts, public.tracker_rows, public.tracker_history from anon, authenticated;
grant select on public.tracker_accounts, public.tracker_rows, public.tracker_history to authenticated;
drop policy if exists "own or coach" on public.tracker_accounts;
create policy "own or coach" on public.tracker_accounts for select to authenticated using (user_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists "own or coach" on public.tracker_rows;
create policy "own or coach" on public.tracker_rows for select to authenticated using (user_id = (select auth.uid()) or (select public.is_coach()));
drop policy if exists "own or coach" on public.tracker_history;
create policy "own or coach" on public.tracker_history for select to authenticated using (user_id = (select auth.uid()) or (select public.is_coach()));

-- Saves a batch of changes. Each change says which version it was made on top of (base).
--   Same version as here: it is saved.
--   Something newer is here: the later change wins, and the other one is kept in tracker_history.
-- Answers with the row as it now stands for every change sent, so the device always ends up matching.
create or replace function public.tracker_save(p_rows jsonb, p_user uuid default null)
returns table (kind text, id text, data jsonb, pos double precision, deleted boolean, seq bigint, won boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid(); who uuid := coalesce(p_user, auth.uid()); coach boolean := public.is_coach();
  s bigint; r record; c public.tracker_rows%rowtype; t timestamptz; w boolean; del boolean;
begin
  if me is null or (who <> me and not coach) then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'rows must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'too many at once' using errcode = '22023'; end if;
  -- One save at a time per account, so the counter never skips past a row another device hasn't seen
  select a.seq into s from public.tracker_accounts a where a.user_id = who and a.mode in ('test','new') for update;
  if not found then raise exception 'account not on row saving' using errcode = '42501'; end if;
  for r in select * from jsonb_to_recordset(p_rows) as x(kind text, id text, data jsonb, pos double precision, deleted boolean, base bigint, at timestamptz) loop
    del := coalesce(r.deleted, false);
    if r.id is null or r.kind is null or octet_length(r.data::text) > 20000 then raise exception 'bad row' using errcode = '22023'; end if;
    if r.data is null and not del then r.data := 'null'::jsonb; end if;   -- a setting can be saved as empty
    -- A clock set in the future must not beat everyone else's changes
    t := least(coalesce(r.at, now()), now());
    select * into c from public.tracker_rows x where x.user_id = who and x.kind = r.kind and x.id = r.id;
    -- Only a coach moves a student's checkpoint
    if r.kind = 'settings' and r.id in ('checkpoint','cpDone') and not coach then w := false;
    elsif c.id is null then
      w := true; s := s + 1;
      insert into public.tracker_rows (user_id,kind,id,data,pos,deleted,changed_at,seq) values (who,r.kind,r.id,r.data,coalesce(r.pos,0),del,t,s);
    elsif c.deleted = del and (del or c.data = r.data) then w := true;   -- already here, such as a save whose reply was lost
    elsif c.seq = coalesce(r.base,0) or t >= coalesce(c.changed_at,'-infinity') then
      w := true; s := s + 1;
      insert into public.tracker_history (user_id,kind,id,data,deleted,changed_at,seq,why) values (who,c.kind,c.id,c.data,c.deleted,c.changed_at,c.seq,'replaced');
      update public.tracker_rows x set data = coalesce(r.data, x.data), deleted = del, changed_at = t, seq = s, saved_at = now()
        where x.user_id = who and x.kind = r.kind and x.id = r.id;
    else
      w := false;
      insert into public.tracker_history (user_id,kind,id,data,deleted,changed_at,seq,why) values (who,r.kind,r.id,r.data,del,t,null,'lost');
    end if;
    return query select r.kind, r.id, x.data, x.pos, coalesce(x.deleted, true), coalesce(x.seq, 0::bigint), w
      from (select 1) one left join public.tracker_rows x on x.user_id = who and x.kind = r.kind and x.id = r.id;
  end loop;
  update public.tracker_accounts a set seq = s where a.user_id = who and a.seq <> s;
end $$;

-- Everything changed since a device last looked, oldest first, up to 1000 at a time. 0 means everything.
create or replace function public.tracker_changes(p_since bigint, p_user uuid default null)
returns table (kind text, id text, data jsonb, pos double precision, deleted boolean, seq bigint)
language sql stable security invoker set search_path = '' as $$
  select r.kind, r.id, case when r.deleted then null else r.data end, r.pos, r.deleted, r.seq from public.tracker_rows r
  where r.user_id = coalesce(p_user, auth.uid()) and r.seq > p_since order by r.seq limit 1000
$$;

-- Puts the rows back together in the old shape: for checking a copy, for the coach dashboard and backups, and for going back.
create or replace function public.tracker_blob(p_user uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select r.kind k, jsonb_agg(r.data order by r.pos, r.seq) v from public.tracker_rows r
      where r.user_id = p_user and not r.deleted and r.kind not in ('settings','balances','bankBals','btypes','agentProfile') group by 1
    union all
    select r.kind, jsonb_object_agg(r.id, r.data) from public.tracker_rows r
      where r.user_id = p_user and not r.deleted and r.kind in ('settings','balances','bankBals') group by 1
    union all
    select r.kind, r.data from public.tracker_rows r where r.user_id = p_user and not r.deleted and r.kind in ('btypes','agentProfile')
  ) x
$$;

-- STEP 2, for doubling up. Copies one account from the old place, which stays the real one. Only reads user_data.
-- Run it as often as wanted: only what differs is written, and anything no longer in the old copy is marked deleted.
create or replace function public.tracker_copy_from_old(p_user uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare s bigint; n int;
begin
  select a.seq into s from public.tracker_accounts a where a.user_id = p_user and a.mode in ('test','copy') for update;
  if not found then raise exception 'account not listed for copying'; end if;
  if not exists (select 1 from public.user_data d where d.user_id = p_user and jsonb_typeof(d.data) = 'object' and d.data <> '{}'::jsonb) then
    raise exception 'no old copy to read'; end if;
  create temp table _new on commit drop as
    select k.key kind, e.v->>'id' id, e.v data, e.n::double precision pos, false gone,
           case when e.v->>'updatedAt' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then (e.v->>'updatedAt')::timestamptz end at
      from public.user_data d, jsonb_each(d.data) k, jsonb_array_elements(case when jsonb_typeof(k.value)='array' then k.value else '[]' end) with ordinality e(v,n)
      where d.user_id = p_user and k.key in ('bets','bonuses','bookies','promos','npt','adj','txns','bankAccounts','bankTxns')
    union all
    select k.key, e.key, e.value, 0, false, null from public.user_data d, jsonb_each(d.data) k, jsonb_each(case when jsonb_typeof(k.value)='object' then k.value else '{}' end) e
      where d.user_id = p_user and k.key in ('settings','balances','bankBals')
    union all
    select k.key, 'all', k.value, 0, false, null from public.user_data d, jsonb_each(d.data) k where d.user_id = p_user and k.key in ('btypes','agentProfile');
  -- Keep the places already given out when the order hasn't changed, so removing one item doesn't rewrite the whole list
  update _new x set pos = coalesce(o.pos, o.top + x.pos)
    from (select n.kind, n.id, r.pos, max(r.pos) over (partition by n.kind) top,
                 coalesce(bool_and(r.id is not null or n.pos > c.last) over (partition by n.kind), true)
                   and not coalesce(bool_or(r.pos <= c.prev) over (partition by n.kind), false) as same
          from _new n
          left join public.tracker_rows r on r.user_id = p_user and r.kind = n.kind and r.id = n.id and not r.deleted
          left join (select m.kind, m.id, lag(q.pos) over (partition by m.kind order by m.pos) prev, max(m.pos) over (partition by m.kind) last
                       from _new m join public.tracker_rows q on q.user_id = p_user and q.kind = m.kind and q.id = m.id and not q.deleted) c0
            on c0.kind = n.kind and c0.id = n.id
          left join (select m.kind, max(m.pos) last from _new m join public.tracker_rows q on q.user_id = p_user and q.kind = m.kind and q.id = m.id and not q.deleted group by 1) l
            on l.kind = n.kind
          cross join lateral (select c0.prev, l.last) c) o
    where o.kind = x.kind and o.id = x.id and o.same and o.top is not null;
  insert into _new select r.kind, r.id, r.data, r.pos, true, null from public.tracker_rows r
    where r.user_id = p_user and not r.deleted and not exists (select 1 from _new x where x.kind = r.kind and x.id = r.id);
  delete from _new x using public.tracker_rows r where r.user_id = p_user and r.kind = x.kind and r.id = x.id
    and r.deleted = x.gone and (x.gone or (r.data = x.data and r.pos = x.pos));
  insert into public.tracker_history (user_id,kind,id,data,deleted,changed_at,seq,why)
    select r.user_id,r.kind,r.id,r.data,r.deleted,r.changed_at,r.seq,'replaced' from public.tracker_rows r join _new x on r.kind = x.kind and r.id = x.id
    where r.user_id = p_user;
  insert into public.tracker_rows (user_id,kind,id,data,pos,deleted,changed_at,seq)
    select p_user, x.kind, x.id, x.data, x.pos, x.gone, x.at, s + row_number() over (order by x.kind, x.pos, x.id) from _new x
  on conflict (user_id,kind,id) do update set data = excluded.data, pos = excluded.pos, deleted = excluded.deleted, changed_at = excluded.changed_at, seq = excluded.seq, saved_at = now();
  get diagnostics n = row_count;
  update public.tracker_accounts a set seq = s + n where a.user_id = p_user and n > 0;
  drop table _new;
  return n;
end $$;

-- True when the copy is exactly the old data, item by item and in the same order. Empty lists count the same as missing ones.
create or replace function public.tracker_copy_matches(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with o as (select k.key, k.value from public.user_data d, jsonb_each(d.data) k where d.user_id = p_user and k.value not in ('[]','{}')),
       n as (select k.key, k.value from jsonb_each(public.tracker_blob(p_user)) k where k.value not in ('[]','{}'))
  select exists (select 1 from o) and not exists ((select * from o except select * from n) union all (select * from n except select * from o))
$$;

revoke all on function public.tracker_save(jsonb,uuid), public.tracker_changes(bigint,uuid), public.tracker_blob(uuid),
  public.tracker_copy_from_old(uuid), public.tracker_copy_matches(uuid) from public, anon, authenticated;
grant execute on function public.tracker_save(jsonb,uuid), public.tracker_changes(bigint,uuid), public.tracker_blob(uuid) to authenticated;

-- Tells other devices "something changed" with one small number, instead of sending the whole account
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='tracker_accounts') then
    alter publication supabase_realtime add table public.tracker_accounts; end if;
exception when undefined_object then null; end $$;
