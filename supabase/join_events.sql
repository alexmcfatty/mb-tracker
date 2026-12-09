-- Run once in the Supabase SQL editor.
-- Anonymous counters for the sign-up page (/join): one row each time the page is opened ('view') or
-- someone starts typing in the form ('start'). No name, email, IP or ID is stored.
-- Rows are written only by the free-signup Edge Function; only coaches can read them (Leads page).

create table if not exists public.join_events (
  id         bigint generated always as identity primary key,
  event      text not null check (event in ('view', 'start')),
  created_at timestamptz not null default now()
);

create index if not exists join_events_created_idx on public.join_events (created_at);

alter table public.join_events enable row level security;

drop policy if exists "coaches read join events" on public.join_events;
create policy "coaches read join events" on public.join_events
  for select to authenticated using (public.is_coach());
