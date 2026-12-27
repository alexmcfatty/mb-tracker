-- Run once in the Supabase SQL editor.
-- Deposit-match offers found in emails that students forward to their personal app address.
--
-- inbox_addresses : one private forwarding address (a random token) per student
-- deposit_offers  : offers pulled out of forwarded emails, plus Gmail "confirm forwarding" codes
-- Only the deposit-offers Edge Function (service role) writes offers. Students read only their own
-- and change them through set_offer_status(). The email text itself is never stored.

create table if not exists public.inbox_addresses (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  token      text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.deposit_offers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null default 'offer' check (kind in ('offer','verify')),
  bookie      text,
  deposit     numeric,            -- deposit needed, in dollars
  bonus       numeric,            -- bonus bet value, in dollars
  match_pct   numeric,            -- e.g. 100 for "100% match"
  expires     date,
  summary     text,               -- one short plain sentence
  confidence  text,               -- high / medium / low
  sender      text,               -- sender domain only, e.g. tab.com.au
  verify_code text,               -- kind = verify: Gmail confirmation code
  verify_link text,               -- kind = verify: Gmail confirmation link (https://mail-settings.google.com/...)
  dedupe_key  text not null,
  status      text not null default 'new' check (status in ('new','done','dismissed')),
  received_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists deposit_offers_user_idx on public.deposit_offers (user_id, received_at desc);

alter table public.inbox_addresses enable row level security;
alter table public.deposit_offers  enable row level security;

drop policy if exists "own address" on public.inbox_addresses;
create policy "own address" on public.inbox_addresses
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own offers" on public.deposit_offers;
create policy "own offers" on public.deposit_offers
  for select to authenticated using (user_id = auth.uid());

-- Coaches cannot read students' offers.
drop policy if exists "coaches read offers" on public.deposit_offers;

-- Get (or create) my forwarding address token.
create or replace function public.get_my_inbox_token()
returns text language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select token into t from inbox_addresses where user_id = auth.uid();
  if t is null then
    t := substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
    insert into inbox_addresses (user_id, token) values (auth.uid(), t);
  end if;
  return t;
end $$;
revoke all on function public.get_my_inbox_token() from public, anon;
grant execute on function public.get_my_inbox_token() to authenticated;

-- Mark one of my offers done / dismissed / new.
create or replace function public.set_offer_status(offer_id uuid, new_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if new_status not in ('new','done','dismissed') then raise exception 'bad status'; end if;
  update deposit_offers set status = new_status where id = offer_id and user_id = auth.uid();
end $$;
revoke all on function public.set_offer_status(uuid, text) from public, anon;
grant execute on function public.set_offer_status(uuid, text) to authenticated;
