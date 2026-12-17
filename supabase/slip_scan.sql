-- Run once in the Supabase SQL editor.
-- Daily counter for the "Scan slip" feature (Edge Function read-betslip).
-- Only the service role (the Edge Function) can read or write it: RLS is on and there are no
-- policies, so students and the browser cannot touch it. It holds counts only, never images or slip text.

create table if not exists public.slip_scan_usage (
  user_id uuid not null,
  day     date not null,
  n       int  not null default 0,
  primary key (user_id, day)
);

alter table public.slip_scan_usage enable row level security;

-- Adds 1 to today's count (Sydney time) and returns the new total.
create or replace function public.slip_scan_bump(uid uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare cur int;
begin
  insert into public.slip_scan_usage (user_id, day, n)
  values (uid, (now() at time zone 'Australia/Sydney')::date, 1)
  on conflict (user_id, day) do update set n = public.slip_scan_usage.n + 1
  returning n into cur;
  return cur;
end;
$$;

revoke all on function public.slip_scan_bump(uuid) from public, anon, authenticated;
grant execute on function public.slip_scan_bump(uuid) to service_role;

-- Check: should return 0 for now.
select count(*) as scans from public.slip_scan_usage;

-- ---- Slip knowledge base (run once; safe to re-run) ----
-- Extra notes the Scan slip reader follows, per bookie. Edit with SQL, no redeploy needed
-- (the function re-reads it every few minutes). Only the service role can read it.
create table if not exists public.slip_kb (
  id         text primary key,
  content    text not null,
  updated_at timestamptz not null default now()
);
alter table public.slip_kb enable row level security;

insert into public.slip_kb (id, content) values ('core',
'GENERAL
- A slip never says which of the student''s accounts it came from. Never guess an account; the app asks the student.
- Ignore bets that are collapsed or cut off (no odds or stake visible). Never invent them.
- A multi is ONE bet at the combined odds. Same game multis count too.
- A bonus bet (stake paid with bonus cash, free bet or credits) is bet_type "bonus". A promo bet is real money with a promotion attached (money back, bonus back, refund as bonus). Anything else is "non-promo".

BET365
- Only Bet365 has dropdown bets in its slip list. Ignore any that are collapsed.
- See the Bet Credits rules above.

CROWNBET
- Students often run several CrownBet accounts on different phones. The account is not on the slip.

TAB
- TAB labels bets that have a promotion. A bet fully visible with no promotion or bonus label is "non-promo".
- selection is the horse name only, without the number in front or the barrier in brackets.
- A promo bet has a box under Collected, e.g. "Race Saver: Run 2nd or 3rd, get stake back up to $10 in bonus bets". That is bet_type "promo"; put the box text in promo. The box belongs to the bet above it.
- A bonus bet shows a green B icon and "$10.00 Bonus Bet" beside Fixed Win Stake. That is bet_type "bonus" and the stake is that amount.

NEDS, SPORTSBET, POINTSBET AND OTHERS
- No notes yet. Add what their slips look like for a bonus bet and for a promo refund.')
on conflict (id) do nothing;

-- Check: should return 1.
select count(*) as kb_rows from public.slip_kb;
