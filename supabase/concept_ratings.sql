-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Students rate how well they understand each concept in the Learn tab: 1 = don't understand, 2 = sort of, 3 = fully.
-- A student can read and write only their own ratings. Coaches can read everyone's (to see who is stuck on what).

create table if not exists public.concept_ratings (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  concept    text not null,
  level      smallint not null check (level between 1 and 3),
  updated_at timestamptz not null default now(),
  primary key (user_id, concept)
);

alter table public.concept_ratings enable row level security;

drop policy if exists "own ratings" on public.concept_ratings;
create policy "own ratings" on public.concept_ratings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "coaches read ratings" on public.concept_ratings;
create policy "coaches read ratings" on public.concept_ratings
  for select to authenticated
  using (public.is_coach());
