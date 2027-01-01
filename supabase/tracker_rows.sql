-- SAVE EACH BET ON ITS OWN
-- Before, every student's tracker was one big file in user_data, sent whole on every save. Here each bet, bonus, balance and
-- setting is its own row, so a device sends and fetches only what changed.
--   tracker_accounts     which accounts have moved, and a counter that goes up by one with every change to that account
--   tracker_rows         the current version of every item
--   tracker_history      every version that was replaced or refused, so nothing typed is ever lost
--   user_data_before_move  each account's full file exactly as it was when it moved. Never cleaned up
-- The full file in user_data is kept up to date for moved accounts too, in the same step as every save. So the coach
-- dashboard, backups and AI coach read it as before, and moving an account back loses nothing.
--   Move one account:       select tracker_move('<user id>');
--   Move it back:           select tracker_move_back('<user id>');
--   Is the file the same?   select tracker_copy_matches('<user id>');
-- Running this file moves nobody. An account that hasn't been moved is not affected by any of it.

create table if not exists public.tracker_accounts (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  mode     text not null default 'off' check (mode in ('off','copy','test','new')),   -- new: moved. test: rows only, no file. off, copy: not moved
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
  why        text not null,                          -- replaced | replaced by old app | lost: an older change arrived after a newer one
  at         timestamptz not null default now()
);
create index if not exists tracker_history_idx on public.tracker_history (user_id, kind, id, n desc);

-- Students and coaches can read. Nobody writes to the tables directly: every change goes through tracker_save.
create table if not exists public.user_data_before_move (
  n          bigint generated always as identity primary key,
  user_id    uuid not null,                          -- not linked to the login, so it outlives everything else
  data       jsonb not null,
  updated_at timestamptz,
  moved_at   timestamptz not null default now()
);
alter table public.user_data_before_move enable row level security;
revoke all on public.user_data_before_move from anon, authenticated;
grant select on public.user_data_before_move to authenticated;
drop policy if exists "coaches read" on public.user_data_before_move;
create policy "coaches read" on public.user_data_before_move for select to authenticated using ((select public.is_coach()));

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

-- BALANCES. A won bonus keeps the amount it added to its bookie's balance (balAdj). The row for a balance leaves those
-- amounts out, so a balance and a bonus changed on two devices can never disagree. The full file has the whole balance:
-- tracker_blob adds them back in, and tracker_items takes them out. With no balAdj anywhere, both are just the balance.

-- Puts the rows back together in the old shape
create or replace function public.tracker_blob(p_user uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select r.kind k, jsonb_agg(r.data order by r.pos, r.seq) v from public.tracker_rows r
      where r.user_id = p_user and not r.deleted and r.kind not in ('settings','balances','bankBals','btypes','agentProfile') group by 1
    union all
    select r.kind, jsonb_object_agg(r.id, r.data) from public.tracker_rows r
      where r.user_id = p_user and not r.deleted and r.kind in ('settings','bankBals') group by 1
    union all
    select 'balances', jsonb_object_agg(coalesce(b.id,w.id), case when w.id is null or (b.id is not null and jsonb_typeof(b.data) <> 'number') then b.data
        else to_jsonb(coalesce((b.data #>> '{}')::numeric,0) + w.won) end)
      from (select r.id, r.data from public.tracker_rows r where r.user_id = p_user and not r.deleted and r.kind = 'balances') b
      full join (select r.data->>'bookieId' id, sum((r.data->>'balAdj')::numeric) won from public.tracker_rows r
        where r.user_id = p_user and not r.deleted and r.kind = 'bonuses' and jsonb_typeof(r.data->'balAdj') = 'number' and r.data->>'bookieId' <> ''
        group by 1 having sum((r.data->>'balAdj')::numeric) <> 0) w on w.id = b.id
      having count(*) > 0
    union all
    select r.kind, r.data from public.tracker_rows r where r.user_id = p_user and not r.deleted and r.kind in ('btypes','agentProfile')
  ) x
$$;

-- A time that can't be read counts as no time, instead of refusing the whole save
create or replace function public.tracker_time(t text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
begin return t::timestamptz; exception when others then return null; end $$;

-- Takes a full file apart into items
create or replace function public.tracker_items(p_data jsonb)
returns table (kind text, id text, data jsonb, pos double precision, at timestamptz)
language sql stable set search_path = '' as $$
  select k.key, e.v->>'id', e.v, e.n::double precision,
         case when e.v->>'updatedAt' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then public.tracker_time(e.v->>'updatedAt') end
    from jsonb_each(p_data) k, jsonb_array_elements(case when jsonb_typeof(k.value)='array' then k.value else '[]' end) with ordinality e(v,n)
    where k.key in ('bets','bonuses','bookies','promos','npt','adj','txns','bankAccounts','bankTxns') and e.v->>'id' <> ''
  union all
  select k.key, e.key, e.value, 0, null from jsonb_each(p_data) k, jsonb_each(case when jsonb_typeof(k.value)='object' then k.value else '{}' end) e
    where k.key in ('settings','bankBals') and e.key <> ''
  union all
  select 'balances', e.key, case when w.won is null or jsonb_typeof(e.value) <> 'number' then e.value else to_jsonb((e.value #>> '{}')::numeric - w.won) end, 0, null
    from jsonb_each(case when jsonb_typeof(p_data->'balances')='object' then p_data->'balances' else '{}' end) e
    left join (select b.v->>'bookieId' id, sum((b.v->>'balAdj')::numeric) won
        from jsonb_array_elements(case when jsonb_typeof(p_data->'bonuses')='array' then p_data->'bonuses' else '[]' end) b(v)
        where jsonb_typeof(b.v->'balAdj') = 'number' group by 1) w on w.id = e.key
    where e.key <> ''
  union all
  select k.key, 'all', k.value, 0, null from jsonb_each(p_data) k where k.key in ('btypes','agentProfile')
$$;

-- The full file as the rows say it should be. Anything in it that isn't kept as rows stays as it was
create or replace function public.tracker_file(p_user uuid, p_old jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(p_old,'{}'::jsonb)
    || coalesce((select jsonb_object_agg(k, case when k in ('settings','balances','bankBals') then '{}'::jsonb else '[]'::jsonb end)
         from unnest(array['bets','bonuses','bookies','promos','npt','adj','txns','bankAccounts','bankTxns','settings','balances','bankBals']) k
         where coalesce(p_old,'{}'::jsonb) ? k), '{}'::jsonb)
    || public.tracker_blob(p_user)
$$;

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
  s bigint; s0 bigint; md text; r record; c public.tracker_rows%rowtype; t timestamptz; w boolean; del boolean;
begin
  if me is null or (who <> me and not coach) then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'rows must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'too many at once' using errcode = '22023'; end if;
  -- One save at a time per account, so the counter never skips past a row another device hasn't seen. The file is held first,
  -- in the same order as everything else that holds both, so two of them can't wait on each other
  perform 1 from public.user_data d where d.user_id = who for update;
  select a.seq, a.mode into s, md from public.tracker_accounts a where a.user_id = who and a.mode in ('test','new') for update;
  if not found then raise exception 'account not on row saving' using errcode = '42501'; end if;
  s0 := s;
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
  if s <> s0 then
    update public.tracker_accounts a set seq = s where a.user_id = who;
    if md = 'new' then
      perform set_config('tracker.from_rows','on',true);
      insert into public.user_data as d (user_id,data,updated_at) values (who, public.tracker_file(who,null), now())
        on conflict (user_id) do update set data = public.tracker_file(who, d.data), updated_at = now();
      perform set_config('tracker.from_rows','off',true);
    end if;
  end if;
end $$;

-- Something other than tracker_save wrote a moved account's full file: a coach's edit, a restore, or an old copy of the app
-- still open somewhere. Its changes are put into the rows, and the file is then written from the rows, so the two never differ.
--   A coach, a restore or the database itself: every difference counts, including things taken out.
--   An old app saving its own account: it may be out of date, so nothing is ever taken out, and for each thing it changed
--     bets, bonuses, deposits: the later change wins, as the app has always done
--     lists with no times on them (bookies, promos...): it counts, unless it is only an older version that a moved device or a coach has
--       replaced since. A version the old app replaced itself doesn't count as older, so switching something off and on again works
--     settings and balances: it counts, as the app has always done
--   Whatever doesn't count is kept in tracker_history as lost.
create or replace function public.tracker_file_written()
returns trigger language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
declare s bigint; top double precision; own boolean; coach boolean; n int; unsure text[] := '{}';
begin
  if current_setting('tracker.from_rows',true) = 'on' then return new; end if;
  if not exists (select 1 from public.tracker_accounts a where a.user_id = new.user_id and a.mode = 'new') then return new; end if;
  perform 1 from public.user_data d where d.user_id = new.user_id for update;   -- the same order as tracker_save, so they can't block each other
  select a.seq into s from public.tracker_accounts a where a.user_id = new.user_id and a.mode = 'new' for update;
  if not found then return new; end if;
  -- 'app': written straight from a signed-in app. 'db': by a function such as restore, so it isn't an out of date app even
  -- when a coach restores their own account
  own := tg_argv[0] = 'app' and coalesce(auth.uid() = new.user_id, false); coach := own and public.is_coach();
  -- An empty file is never a real change
  if new.data is null or jsonb_typeof(new.data) <> 'object' or new.data = '{}'::jsonb then
    new.data := public.tracker_file(new.user_id, case when tg_op = 'UPDATE' then old.data end); return new; end if;
  select coalesce(max(r.pos),0) into top from public.tracker_rows r where r.user_id = new.user_id;
  -- An old app that has lost a won bonus still has its winnings in the balance, and they would be counted twice. So that
  -- bookie's balance is left alone when the app has no bonuses at all, or when its balance is the one already saved
  if own then
    select coalesce(array_agg(distinct r.data->>'bookieId'),'{}') into unsure from public.tracker_rows r
      where r.user_id = new.user_id and r.kind = 'bonuses' and not r.deleted and jsonb_typeof(r.data->'balAdj') = 'number' and r.data->'balAdj' <> '0'
        and r.id not in (select b.v->>'id' from jsonb_array_elements(case when jsonb_typeof(new.data->'bonuses')='array' then new.data->'bonuses' else '[]' end) b(v) where b.v->>'id' is not null)
        and (coalesce(new.data->'bonuses','[]') in ('[]','null')
          or new.data->'balances'->(r.data->>'bookieId') = (select d.data->'balances'->(r.data->>'bookieId') from public.user_data d where d.user_id = new.user_id));
  end if;
  with i as (select distinct on (x.kind, x.id) x.* from public.tracker_items(new.data) x order by x.kind, x.id, x.pos),
  d as (   -- everything that differs, and whether this version of it has been here before
    select i.kind, i.id, i.data, i.at, i.pos, r.id is null as fresh, r.pos rpos, r.changed_at, r.data ? 'updatedAt' as timed,
           exists (select 1 from public.tracker_history h where h.user_id = new.user_id and h.kind = i.kind and h.id = i.id and h.data = i.data) as seen,
           exists (select 1 from public.tracker_history h where h.user_id = new.user_id and h.kind = i.kind and h.id = i.id and h.data = i.data and h.why = 'replaced') as stale
      from i left join public.tracker_rows r on r.user_id = new.user_id and r.kind = i.kind and r.id = i.id
      where r.id is null or r.deleted or r.data is distinct from i.data
  ), e as (
    select d.*, case
        when not own or (d.fresh and not (d.kind = 'balances' and d.id = any(unsure))) then not (own and not coach and d.kind = 'settings' and d.id in ('checkpoint','cpDone'))
        when d.kind = 'settings' and d.id in ('checkpoint','cpDone') then coach
        when d.kind = 'balances' and d.id = any(unsure) then false
        when d.kind in ('settings','balances','bankBals','btypes','agentProfile') then true
        when d.at is null and not coalesce(d.timed,false) then not d.stale
        else coalesce(d.at,'-infinity') > coalesce(d.changed_at,'-infinity') end as counts from d
  ), c as (
    select e.kind, e.id, e.data, coalesce(e.rpos, top + e.pos) pos, false gone, case when own then coalesce(least(e.at,now()), now()) else now() end at
      from e where e.counts
    union all
    select r.kind, r.id, r.data, r.pos, true, now() from public.tracker_rows r
      where not own and r.user_id = new.user_id and not r.deleted and not exists (select 1 from i where i.kind = r.kind and i.id = r.id)
  ), h as (
    insert into public.tracker_history (user_id,kind,id,data,deleted,changed_at,seq,why)
      select r.user_id,r.kind,r.id,r.data,r.deleted,r.changed_at,r.seq,case when own then 'replaced by old app' else 'replaced' end from public.tracker_rows r join c on c.kind = r.kind and c.id = r.id where r.user_id = new.user_id
      union all
      select new.user_id,e.kind,e.id,e.data,false,e.at,null,'lost' from e where not e.counts and not e.seen
  )
  insert into public.tracker_rows as t (user_id,kind,id,data,pos,deleted,changed_at,seq)
    select new.user_id, c.kind, c.id, c.data, c.pos, c.gone, c.at, s + row_number() over (order by c.pos, c.kind, c.id) from c
  on conflict (user_id,kind,id) do update set data = excluded.data, deleted = excluded.deleted, changed_at = excluded.changed_at, seq = excluded.seq, saved_at = now();
  get diagnostics n = row_count;
  if n > 0 then update public.tracker_accounts a set seq = s + n where a.user_id = new.user_id; end if;
  new.data := public.tracker_file(new.user_id, new.data);
  return new;
end $$;
drop trigger if exists tracker_file_written on public.user_data;
drop trigger if exists tracker_file_written_app on public.user_data;
create trigger tracker_file_written before insert or update of data on public.user_data for each row
  when (current_user <> 'authenticated') execute function public.tracker_file_written('db');
create trigger tracker_file_written_app before insert or update of data on public.user_data for each row
  when (current_user = 'authenticated') execute function public.tracker_file_written('app');

-- Everything changed since a device last looked, oldest first, up to 1000 at a time. 0 means everything.
create or replace function public.tracker_changes(p_since bigint, p_user uuid default null)
returns table (kind text, id text, data jsonb, pos double precision, deleted boolean, seq bigint)
language sql stable security invoker set search_path = '' as $$
  select r.kind, r.id, case when r.deleted then null else r.data end, r.pos, r.deleted, r.seq from public.tracker_rows r
  where r.user_id = coalesce(p_user, auth.uid()) and r.seq > p_since order by r.seq limit 1000
$$;

-- Copies one account from its full file, which stays the real one until the account is moved. Only reads user_data.
-- Run it as often as wanted: only what differs is written, and anything no longer in the old copy is marked deleted.
create or replace function public.tracker_copy_from_old(p_user uuid)
-- Nested loops are off here and in the trigger above: straight after a move the database has no counts for the new rows and
-- would otherwise compare every bet with every other bet (9 seconds for 9,000 bets instead of a fraction of one)
returns int language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
declare s bigint; n int;
begin
  select a.seq into s from public.tracker_accounts a where a.user_id = p_user and a.mode in ('test','copy') for update;
  if not found then raise exception 'account not listed for copying'; end if;
  if not exists (select 1 from public.user_data d where d.user_id = p_user and jsonb_typeof(d.data) = 'object' and d.data <> '{}'::jsonb) then
    raise exception 'no old copy to read'; end if;
  create temp table _new on commit drop as select i.kind, i.id, i.data, i.pos, false gone, i.at from public.user_data d, public.tracker_items(d.data) i where d.user_id = p_user;
  analyze pg_temp._new;
  analyze public.tracker_rows;
  -- Keep the places already given out when the order hasn't changed, so removing one item doesn't rewrite the whole list
  update pg_temp._new x set pos = coalesce(o.pos, o.top + x.pos)
    from (select n.kind, n.id, r.pos, max(r.pos) over (partition by n.kind) top,
                 coalesce(bool_and(r.id is not null or n.pos > c.last) over (partition by n.kind), true)
                   and not coalesce(bool_or(r.pos <= c.prev) over (partition by n.kind), false) as same
          from pg_temp._new n
          left join public.tracker_rows r on r.user_id = p_user and r.kind = n.kind and r.id = n.id and not r.deleted
          left join (select m.kind, m.id, lag(q.pos) over (partition by m.kind order by m.pos) prev, max(m.pos) over (partition by m.kind) last
                       from pg_temp._new m join public.tracker_rows q on q.user_id = p_user and q.kind = m.kind and q.id = m.id and not q.deleted) c0
            on c0.kind = n.kind and c0.id = n.id
          left join (select m.kind, max(m.pos) last from pg_temp._new m join public.tracker_rows q on q.user_id = p_user and q.kind = m.kind and q.id = m.id and not q.deleted group by 1) l
            on l.kind = n.kind
          cross join lateral (select c0.prev, l.last) c) o
    where o.kind = x.kind and o.id = x.id and o.same and o.top is not null;
  insert into pg_temp._new select r.kind, r.id, r.data, r.pos, true, null from public.tracker_rows r
    where r.user_id = p_user and not r.deleted and not exists (select 1 from pg_temp._new x where x.kind = r.kind and x.id = r.id);
  delete from pg_temp._new x using public.tracker_rows r where r.user_id = p_user and r.kind = x.kind and r.id = x.id
    and r.deleted = x.gone and (x.gone or (r.data = x.data and r.pos = x.pos));
  insert into public.tracker_history (user_id,kind,id,data,deleted,changed_at,seq,why)
    select r.user_id,r.kind,r.id,r.data,r.deleted,r.changed_at,r.seq,'replaced' from public.tracker_rows r join pg_temp._new x on r.kind = x.kind and r.id = x.id
    where r.user_id = p_user;
  insert into public.tracker_rows (user_id,kind,id,data,pos,deleted,changed_at,seq)
    select p_user, x.kind, x.id, x.data, x.pos, x.gone, x.at, s + row_number() over (order by x.kind, x.pos, x.id) from pg_temp._new x
  on conflict (user_id,kind,id) do update set data = excluded.data, pos = excluded.pos, deleted = excluded.deleted, changed_at = excluded.changed_at, seq = excluded.seq, saved_at = now();
  get diagnostics n = row_count;
  update public.tracker_accounts a set seq = s + n where a.user_id = p_user and n > 0;
  drop table pg_temp._new;
  return n;
end $$;

-- True when the copy is exactly the old data, item by item and in the same order. Empty lists count the same as missing ones.
create or replace function public.tracker_copy_matches(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with o as (select k.key, k.value from public.user_data d, jsonb_each(d.data) k where d.user_id = p_user and k.value not in ('[]','{}')),
       n as (select k.key, k.value from jsonb_each(public.tracker_blob(p_user)) k where k.value not in ('[]','{}'))
  select exists (select 1 from o) and not exists ((select * from o except select * from n) union all (select * from n except select * from o))
$$;

-- MOVE one account. Keeps its full file as it is now, copies it, checks the copy is exact, then moves it: all of that or none of it.
create or replace function public.tracker_move(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform 1 from public.user_data d where d.user_id = p_user for update;
  if not found then raise exception 'no full file for this account'; end if;
  if exists (select 1 from public.tracker_accounts a where a.user_id = p_user and a.mode = 'new') then return 'already moved'; end if;
  insert into public.user_data_before_move (user_id,data,updated_at) select d.user_id, d.data, d.updated_at from public.user_data d where d.user_id = p_user;
  insert into public.tracker_accounts (user_id,mode) values (p_user,'copy') on conflict (user_id) do update set mode = 'copy';
  n := public.tracker_copy_from_old(p_user);
  if not public.tracker_copy_matches(p_user) then raise exception 'the copy is not exact, so nothing was moved'; end if;
  update public.tracker_accounts a set mode = 'new' where a.user_id = p_user;
  -- Nothing in the file changes. This tells any app that is open to load again, so it switches over straight away
  update public.user_data d set updated_at = now() where d.user_id = p_user;
  return 'moved, ' || n || ' items copied';
end $$;

-- MOVE IT BACK. The full file is already up to date, so this only changes which way the app saves.
create or replace function public.tracker_move_back(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare same boolean;
begin
  perform 1 from public.user_data d where d.user_id = p_user for update;
  same := public.tracker_copy_matches(p_user);
  update public.tracker_accounts a set mode = 'off' where a.user_id = p_user and a.mode = 'new';
  if not found then return 'was not moved'; end if;
  return case when same then 'moved back, full file is up to date' else 'moved back, but the file and the rows differed: check before relying on it' end;
end $$;

revoke all on function public.tracker_save(jsonb,uuid), public.tracker_changes(bigint,uuid), public.tracker_blob(uuid),
  public.tracker_copy_from_old(uuid), public.tracker_copy_matches(uuid), public.tracker_items(jsonb), public.tracker_time(text), public.tracker_file(uuid,jsonb),
  public.tracker_file_written(), public.tracker_move(uuid), public.tracker_move_back(uuid) from public, anon, authenticated;
grant execute on function public.tracker_save(jsonb,uuid), public.tracker_changes(bigint,uuid), public.tracker_blob(uuid) to authenticated;

-- Tells other devices "something changed" with one small number, instead of sending the whole account
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='tracker_accounts') then
    alter publication supabase_realtime add table public.tracker_accounts; end if;
exception when undefined_object then null; end $$;
