-- Weekly self-audits: what each student said about their own week (audit.js). Run once, before the app that uses it goes live.
-- Its own table, so it never touches user_data, tracker_rows or anything else a student's bets are saved in.
-- A student can add one a week and read their own. Coaches can read them all. Nobody can change or delete one from the app.
create table if not exists public.self_audits (
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  done_at    timestamptz not null default now(),
  answers    jsonb not null check (jsonb_typeof(answers) = 'object' and length(answers::text) < 8000),
  primary key (user_id, week_start)
);
alter table public.self_audits enable row level security;
revoke all on public.self_audits from anon, authenticated;
grant select, insert (user_id, week_start, answers) on public.self_audits to authenticated;
drop policy if exists "own self_audits" on public.self_audits;
create policy "own self_audits" on public.self_audits for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "coaches read self_audits" on public.self_audits;
create policy "coaches read self_audits" on public.self_audits for select to authenticated using (public.is_coach());
-- Only for a week that has ended, and not long after it (a phone that was offline can still send it)
drop policy if exists "add own self_audit" on public.self_audits;
create policy "add own self_audit" on public.self_audits for insert to authenticated with check (
  user_id = (select auth.uid())
  and week_start + 7 <= (now() at time zone 'Australia/Sydney')::date
  and week_start + 28 > (now() at time zone 'Australia/Sydney')::date
);
