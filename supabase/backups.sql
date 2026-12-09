-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Automatic daily backups, kept in the same project, plus a per-account restore.
--   user_data_backups  one snapshot of each student's data, taken daily when it changed (kept 14 days, newest always kept)
--   table_backups      a daily copy of the small business tables, the AI coach knowledge base and an email list
--   run_daily_backup() does both, then removes snapshots older than 14 days
--   restore_user_data(backup_id) coaches only: puts one account's data back to a snapshot, after saving what is there now
-- This protects against deletions and overwrites. It does NOT protect against losing the whole project, so keep downloading
-- the file from the Backup button in the coach dashboard and store it somewhere else.

create table if not exists public.user_data_backups (
  id        bigint generated always as identity primary key,
  user_id   uuid not null,
  taken_at  timestamptz not null default now(),
  source    text not null default 'daily',   -- daily | pre-restore
  bets      int,
  bonuses   int,
  data      jsonb not null
);
create index if not exists user_data_backups_user_idx on public.user_data_backups (user_id, taken_at desc);
alter table public.user_data_backups enable row level security;
drop policy if exists "coaches read user backups" on public.user_data_backups;
create policy "coaches read user backups" on public.user_data_backups for select to authenticated using (public.is_coach());

create table if not exists public.table_backups (
  id          bigint generated always as identity primary key,
  taken_at    timestamptz not null default now(),
  table_name  text not null,
  row_count   int not null,
  rows        jsonb not null
);
create index if not exists table_backups_idx on public.table_backups (table_name, taken_at desc);
alter table public.table_backups enable row level security;
drop policy if exists "coaches read table backups" on public.table_backups;
create policy "coaches read table backups" on public.table_backups for select to authenticated using (public.is_coach());

create or replace function public.run_daily_backup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n_users int;
  n_tables int := 0;
  t text;
  r jsonb;
begin
  -- 1. Each student's data, only when it changed since their last snapshot
  insert into public.user_data_backups (user_id, source, bets, bonuses, data)
  select d.user_id, 'daily',
         coalesce(jsonb_array_length(d.data -> 'bets'), 0),
         coalesce(jsonb_array_length(d.data -> 'bonuses'), 0),
         d.data
  from public.user_data d
  where not exists (
    select 1 from public.user_data_backups b
    where b.user_id = d.user_id and b.source = 'daily' and b.taken_at >= d.updated_at
  );
  get diagnostics n_users = row_count;

  -- 2. The small business tables (including the AI coach knowledge base)
  foreach t in array array['leads','pipeline','coach_settings','coach_contacts','coach_resolved','student_labels',
                           'coach_cp_briefed','free_users','ai_access','coach_users','free_course','coach_kb'] loop
    begin
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into r;
      insert into public.table_backups (table_name, row_count, rows) values (t, jsonb_array_length(r), r);
      n_tables := n_tables + 1;
    exception when undefined_table then
      null;
    end;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'created_at', created_at)), '[]'::jsonb)
    into r from auth.users;
  insert into public.table_backups (table_name, row_count, rows) values ('auth_emails', jsonb_array_length(r), r);

  -- 3. Keep 14 days. A person's newest snapshot is always kept, however old.
  delete from public.user_data_backups b
  where b.taken_at < now() - interval '14 days'
    and exists (select 1 from public.user_data_backups n where n.user_id = b.user_id and n.taken_at > b.taken_at);
  delete from public.table_backups where taken_at < now() - interval '14 days';

  return jsonb_build_object('students_snapshotted', n_users, 'tables_copied', n_tables, 'at', now());
end;
$$;
revoke all on function public.run_daily_backup() from public;

create or replace function public.restore_user_data(p_backup bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
begin
  if not public.is_coach() then
    raise exception 'Coaches only';
  end if;
  select * into b from public.user_data_backups where id = p_backup;
  if not found then
    raise exception 'No such backup';
  end if;
  -- Save what is there now, so the restore can be undone
  insert into public.user_data_backups (user_id, source, bets, bonuses, data)
  select user_id, 'pre-restore',
         coalesce(jsonb_array_length(data -> 'bets'), 0), coalesce(jsonb_array_length(data -> 'bonuses'), 0), data
  from public.user_data where user_id = b.user_id;
  update public.user_data set data = b.data, updated_at = now() where user_id = b.user_id;
  if not found then
    insert into public.user_data (user_id, data, updated_at) values (b.user_id, b.data, now());
  end if;
  return jsonb_build_object('restored_user', b.user_id, 'from', b.taken_at);
end;
$$;
revoke all on function public.restore_user_data(bigint) from public;
grant execute on function public.restore_user_data(bigint) to authenticated;

-- Schedule: every day at 17:00 UTC (4am Sydney in summer). Needs pg_cron, which the alert jobs already turned on.
select cron.unschedule(jobid) from cron.job where jobname = 'daily-backup';
select cron.schedule('daily-backup', '0 17 * * *', $$select public.run_daily_backup();$$);
