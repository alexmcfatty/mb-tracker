-- One betting plan a day for an account, made outside the app and shown in To do (dayplan.js). Run once, before the app that uses it.
-- Its own table, so it never touches user_data, tracker_rows or anything else a student's bets are saved in.
-- An account can read its own plans and change one thing on them: marks, which steps were done or weren't on. Nobody else can read
-- them, coaches included. Plans are added from the SQL side only. An account with no rows here sees nothing new.
set lock_timeout='3s';   -- the link to auth.users locks it for a moment: fail and run again rather than hold up sign-ins
create table if not exists public.day_plans (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  plan    jsonb not null check (jsonb_typeof(plan) = 'object' and length(plan::text) < 60000),
  marks   jsonb not null default '{}'::jsonb check (jsonb_typeof(marks) = 'object' and length(marks::text) < 2000),
  made_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.day_plans enable row level security;
revoke all on public.day_plans from anon, authenticated;
grant select, update (marks) on public.day_plans to authenticated;
drop policy if exists "own day_plans" on public.day_plans;
create policy "own day_plans" on public.day_plans for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "mark own day_plans" on public.day_plans;
create policy "mark own day_plans" on public.day_plans for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
select count(*) as plans from public.day_plans;
