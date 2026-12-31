-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach(), and pipeline.sql).
-- Payments for the coach dashboard: one row per invoice, and one row per amount that came in, was refunded, or was
-- sent to a student as a referral thank you. No card numbers are ever stored here. Only coaches can read or change it.
-- The person paying sees their own invoice at /pay/ through get_invoice(), which needs the long random code in their link.

create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  number      bigint generated always as identity (start with 1001) unique,
  token       text not null unique default replace(gen_random_uuid()::text, '-', ''),
  lead_id     uuid,                       -- who it is for, when they came from the Leads page
  pipeline_id uuid,                       -- and once they are in the Pipeline
  name        text not null,
  email       text,
  description text not null,
  amount      numeric(10,2) not null check (amount > 0),
  issued_on   date not null default current_date,
  due_on      date,
  card_link   text check (card_link is null or card_link ~ '^https://'),
  cancelled   boolean not null default false,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.payment_events (
  id          uuid primary key default gen_random_uuid(),
  payment_id  uuid references public.payments(id) on delete restrict,  -- empty for a referral thank you
  kind        text not null check (kind in ('paid', 'refund', 'payout')),
  amount      numeric(10,2) not null check (amount > 0),
  method      text,
  happened_on date not null default current_date,
  payee       text,                       -- who a referral thank you went to
  lead_id     uuid unique,                -- the mate it was for, so one mate can't be thanked for twice
  note        text,                       -- coaches only, never shown on the invoice
  created_by  text,
  created_at  timestamptz not null default now(),
  check ((kind = 'payout') = (payment_id is null)),
  check (kind = 'payout' or lead_id is null)
);
create index if not exists payment_events_payment_idx on public.payment_events (payment_id);

alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.payments, public.payment_events from anon;

drop policy if exists "coaches manage payments" on public.payments;
create policy "coaches manage payments" on public.payments
  for all to authenticated using (public.is_coach()) with check (public.is_coach());
drop policy if exists "coaches manage payment events" on public.payment_events;
create policy "coaches manage payment events" on public.payment_events
  for all to authenticated using (public.is_coach()) with check (public.is_coach());

-- One invoice, for the person holding its link. Bank details come along only while something is still owed.
create or replace function public.get_invoice(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with p as (
    select * from public.payments where token = p_token and p_token ~ '^[0-9a-f]{32}$'
  ), t as (
    select coalesce(sum(e.amount) filter (where e.kind = 'paid'), 0) as paid,
           coalesce(sum(e.amount) filter (where e.kind = 'refund'), 0) as refunded,
           coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'amount', e.amount, 'method', e.method, 'on', e.happened_on)
             order by e.happened_on, e.created_at), '[]'::jsonb) as events
    from public.payment_events e join p on p.id = e.payment_id
  ), s as (
    select coalesce((select value from public.coach_settings where key = 'payments'), '{}'::jsonb) as v
  )
  select jsonb_build_object(
    'number', p.number, 'name', p.name, 'description', p.description, 'amount', p.amount,
    'issued_on', p.issued_on, 'due_on', p.due_on, 'cancelled', p.cancelled,
    'paid', t.paid, 'refunded', t.refunded, 'events', t.events,
    'business', jsonb_build_object('name', s.v->'name', 'abn', s.v->'abn', 'email', s.v->'email', 'gst', s.v->'gst')
  ) || case when p.cancelled or t.paid >= p.amount then '{}'::jsonb else jsonb_build_object(
    'card_link', p.card_link,
    'bank', jsonb_build_object('account_name', s.v->'account_name', 'bsb', s.v->'bsb', 'account', s.v->'account', 'payid', s.v->'payid')
  ) end
  from p, t, s;
$$;
revoke all on function public.get_invoice(text) from public;
grant execute on function public.get_invoice(text) to anon, authenticated;

-- Check: should return 0 and 0 the first time.
select (select count(*) from public.payments) as payments, (select count(*) from public.payment_events) as events;
