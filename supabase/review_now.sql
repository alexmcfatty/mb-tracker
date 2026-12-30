-- "Review now" in the coach dashboard: one student, any day, same facts as the Sunday review.
-- Run after weekly_review.sql. Only the review-now Edge function (service role) writes here.
-- Kept apart from weekly_reports so it can't upset the Sunday run, its Telegram messages or the weekly summary.
create table if not exists public.review_now (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  created_at      timestamptz not null default now(),
  created_by      text,
  checkpoint      int,
  verdict         text not null check (verdict in ('ready','not_yet','check_in')),
  summary         text not null,
  student_message text not null
);
alter table public.review_now enable row level security;
revoke all on public.review_now from anon, authenticated;
grant select on public.review_now to authenticated;
drop policy if exists "coaches read review_now" on public.review_now;
create policy "coaches read review_now" on public.review_now for select to authenticated using (public.is_coach());

-- The last 7 days up to today for one counted student. Reads only. Null if the student is left out of the figures.
create or replace function public.review_now_facts(target uuid) returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select f from review.facts((now() at time zone 'Australia/Sydney')::date) f where f->>'user_id' = target::text
$fn$;
revoke all on function public.review_now_facts(uuid) from public, anon, authenticated;
grant execute on function public.review_now_facts(uuid) to service_role;
