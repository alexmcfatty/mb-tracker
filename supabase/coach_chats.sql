-- AI coach conversations, so Alex and Lenny can see what students ask. Run once, before deploying coach-chat.
-- Only the coach-chat Edge function (service role) writes here. Kept apart from user_data: it never touches synced student data.
create table if not exists public.coach_chats (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  checkpoint int,
  question   text not null,
  answer     text not null
);
create index if not exists coach_chats_user_time on public.coach_chats (user_id, created_at desc);
alter table public.coach_chats enable row level security;
revoke all on public.coach_chats from anon, authenticated;
grant select on public.coach_chats to authenticated;
drop policy if exists "coaches read coach_chats" on public.coach_chats;
create policy "coaches read coach_chats" on public.coach_chats for select to authenticated using (public.is_coach());
