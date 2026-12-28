-- Run in the Supabase SQL editor. Safe to run more than once, and safe if the table was already locked.
-- "Share Results" saves a copy of a student's tracker, with their email, in public.shares. This makes a copy
-- readable only by the student who made it, or by someone who has its exact link. Nobody can list them.
-- Existing links keep working. The result at the bottom says LOCKED, and whether outsiders could read them before.

begin;

-- 1. Links must be unguessable for this to work
do $$
begin
  if (select format_type(atttypid, atttypmod) from pg_attribute
      where attrelid = 'public.shares'::regclass and attname = 'id') <> 'uuid' then
    raise exception 'shares.id is not a uuid, so links could be guessed. Nothing was changed.';
  end if;
end $$;

-- 2. Note how it was before
drop table if exists pg_temp.shares_before;
create temp table shares_before as
select not c.relrowsecurity
       and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
    or exists (
         select 1 from pg_policies p
         where p.schemaname = 'public' and p.tablename = 'shares' and p.permissive = 'PERMISSIVE'
           and p.cmd in ('SELECT', 'ALL')
           and p.roles && array['public', 'anon', 'authenticated']::name[]
           and coalesce(p.qual, 'true') !~ 'auth\.(uid|jwt)|is_coach'
       ) as was_open
from pg_class c where c.oid = 'public.shares'::regclass;

-- 3. Remove every old rule, then let students see and change only their own copies
alter table public.shares enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'shares' loop
    execute format('drop policy %I on public.shares', p.policyname);
  end loop;
end $$;
revoke all on public.shares from public, anon, authenticated;
grant select, insert, delete on public.shares to authenticated;
create policy "own shares read" on public.shares
  for select to authenticated using (user_id::text = auth.uid()::text);
create policy "own shares add" on public.shares
  for insert to authenticated with check (user_id::text = auth.uid()::text);
create policy "own shares delete" on public.shares
  for delete to authenticated using (user_id::text = auth.uid()::text);

-- 4. Opening a link: returns that one copy and nothing else
create or replace function public.get_share(p_id uuid)
returns table (data jsonb, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.data::jsonb, s.email::text from public.shares s where s.id = p_id;
$$;
revoke all on function public.get_share(uuid) from public;
grant execute on function public.get_share(uuid) to anon, authenticated;

commit;

notify pgrst, 'reload schema';

select 'LOCKED' as shared_links,
       case when (select was_open from shares_before) then 'YES, outsiders could read them until now'
            else 'No, they were already locked' end as open_before,
       (select count(*) from public.shares) as saved_copies;
