-- Fortnightly "say hi" reminders for coaches. Run after weekly_review.sql and coach_contacts.sql.
-- Holds who was suggested, when, with what opener, and who is away. Never touches a student's own data.
-- Nothing here is ever sent to a student. Coaches only.
create table if not exists public.coach_checkins (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  suggested_at timestamptz,                        -- when a coach was last reminded about them
  reminded     boolean not null default false,     -- true if Telegram raised it, false if a coach pressed Check in
  win          text,                               -- the tracker fact shown with it, if there was one
  note         text,                               -- anything else worth knowing first
  opener       text,                               -- rough first message, for the coach to change
  used         text[] not null default '{}',       -- wins already mentioned, so none is repeated
  win_keys     text[] not null default '{}',       -- the one in the current opener
  away_until   date                                -- last day they are away: no reminders until after it
);
alter table public.coach_checkins enable row level security;
revoke all on public.coach_checkins from anon, authenticated;
grant select, insert, update on public.coach_checkins to authenticated;
grant all on public.coach_checkins to service_role;
drop policy if exists "coaches manage checkins" on public.coach_checkins;
create policy "coaches manage checkins" on public.coach_checkins
  for all to authenticated using (public.is_coach()) with check (public.is_coach());

-- Name, checkpoint, profit and days since last bet for every counted student, from the Sunday review's own sums.
-- Reads only, and only the coach-alerts function can call it.
create or replace function public.checkin_facts() returns setof jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('user_id',f->'user_id','name',f->'name','checkpoint',f->'checkpoint','finished',f->'finished','day',f->'day','profit',f->'profit','idle_days',f->'idle_days')
  from review.facts((now() at time zone 'Australia/Sydney')::date) f
$fn$;
revoke all on function public.checkin_facts() from public, anon, authenticated;
grant execute on function public.checkin_facts() to service_role;
