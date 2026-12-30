-- Run once in the Supabase SQL editor, BEFORE deploying the matching deposit-offers function.
-- Offers list for friends who have no login. Only adds two new tables: no existing table or student data is touched.
--
-- friend_inboxes : one private forwarding address per friend, owned by the coach who added them
-- friend_offers  : offers found in that friend's forwarded emails (never the email text itself)
-- Each coach sees only the friends they added. Students and visitors see nothing.
-- For friends who hold and bet on their own accounts, and set up the forwarding themselves.

create table if not exists public.friend_inboxes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 40),
  token      text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  created_at timestamptz not null default now()
);

create table if not exists public.friend_offers (
  id          uuid primary key default gen_random_uuid(),
  friend_id   uuid not null references public.friend_inboxes(id) on delete cascade,
  kind        text not null default 'offer' check (kind in ('offer','verify')),
  bookie      text,
  deposit     numeric,
  bonus       numeric,
  match_pct   numeric,
  expires     date,
  summary     text,
  confidence  text,
  sender      text,
  verify_code text,
  verify_link text,
  dedupe_key  text not null,
  status      text not null default 'new' check (status in ('new','done','dismissed')),
  received_at timestamptz not null default now(),
  unique (friend_id, dedupe_key)
);

alter table public.friend_inboxes enable row level security;
alter table public.friend_offers  enable row level security;

-- Only the columns the page needs can be written. The function (service role) writes the offers.
revoke all on public.friend_inboxes, public.friend_offers from public, anon, authenticated;
grant select, delete on public.friend_inboxes to authenticated;
grant insert (name) on public.friend_inboxes to authenticated;
grant select on public.friend_offers to authenticated;
grant update (status) on public.friend_offers to authenticated;
grant all on public.friend_inboxes, public.friend_offers to service_role;

drop policy if exists "coach own friends" on public.friend_inboxes;
create policy "coach own friends" on public.friend_inboxes
  for all to authenticated
  using (owner_id = auth.uid() and public.is_coach())
  with check (owner_id = auth.uid() and public.is_coach());

drop policy if exists "coach own friends offers" on public.friend_offers;
create policy "coach own friends offers" on public.friend_offers
  for all to authenticated
  using (public.is_coach() and exists (select 1 from public.friend_inboxes f where f.id = friend_id and f.owner_id = auth.uid()))
  with check (public.is_coach() and exists (select 1 from public.friend_inboxes f where f.id = friend_id and f.owner_id = auth.uid()));
