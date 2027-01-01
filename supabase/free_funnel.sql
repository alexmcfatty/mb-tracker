-- Run once in the Supabase SQL editor, after leads.sql, free_course.sql and join_events.sql. Safe to run again.
-- 1. Where each free-course person is up to. 2. Which link or app page visits came from. 3. Totals for the coach dashboard.
-- Nothing here reads or changes the tracker's own data (user_data, tracker_rows).

-- One row per free account: the step they are on, the match they picked, and any question they asked.
create table if not exists public.free_progress (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  step       text not null check (length(step) <= 40),
  state      jsonb not null check (pg_column_size(state) < 20000),
  updated_at timestamptz not null default now()
);
alter table public.free_progress enable row level security;
revoke all on public.free_progress from anon, authenticated;
grant select, insert, update on public.free_progress to authenticated;
drop policy if exists "own progress read" on public.free_progress;
create policy "own progress read" on public.free_progress for select to authenticated using (user_id = auth.uid() or public.is_coach());
drop policy if exists "own progress add" on public.free_progress;
create policy "own progress add" on public.free_progress for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own progress change" on public.free_progress;
create policy "own progress change" on public.free_progress for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Anonymous counts get the link tag and the page. Still no name, email, IP or ID.
alter table public.join_events add column if not exists source text check (length(source) <= 40);
alter table public.join_events add column if not exists page text check (length(page) <= 20);
alter table public.join_events drop constraint if exists join_events_event_check;
alter table public.join_events add constraint join_events_event_check check (event in ('land', 'view', 'start'));

-- Visits by source for the last N days, coaches only. Counted here so a busy week can't hit the 1,000-row limit.
create or replace function public.join_funnel(days int default 7)
returns table (event text, source text, page text, n bigint)
language sql stable security definer set search_path = '' as $fn$
  select e.event, coalesce(e.source, ''), coalesce(e.page, ''), count(*)
  from public.join_events e
  where public.is_coach() and e.created_at >= now() - make_interval(days => least(greatest(days, 1), 365))
  group by 1, 2, 3
$fn$;
revoke all on function public.join_funnel(int) from public, anon;
grant execute on function public.join_funnel(int) to authenticated;

select (select count(*) from public.free_progress) as progress_rows, (select count(*) from public.join_events) as visit_rows;
