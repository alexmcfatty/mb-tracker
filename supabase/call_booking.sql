-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()), then deploy the book-call function.
-- Calls booked on /book/. People never touch these tables: everything goes through the book-call function.
-- Coaches' hours and the on/off switch live in coach_settings, key 'booking', edited in the coach dashboard under Leads, Calls.

create extension if not exists btree_gist;

create table if not exists public.call_bookings (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique,          -- the private link in their emails
  coach      text not null,                 -- 'alex' or 'lenny', from coach_settings
  starts_at  timestamptz not null,
  ends_at    timestamptz not null check (ends_at > starts_at),
  status     text not null default 'booked' check (status in ('booked','cancelled','done','no_show')),
  name       text not null,
  email      text not null,
  phone      text,
  tz         text not null,                 -- their time zone, so messages show their own time
  stage      text,                          -- where they're up to
  note       text,                          -- what they want to talk about
  source     text,
  confirmed  timestamptz,                   -- they tapped "I'll be there"
  seq        int not null default 0,        -- goes up with every change, so calendars update
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The database itself refuses two calls at once for one coach, even if two people press Book in the same second
  constraint call_bookings_no_overlap exclude using gist (coach with =, tstzrange(starts_at, ends_at) with &&) where (status = 'booked')
);
create index if not exists call_bookings_start_idx on public.call_bookings (starts_at);
create index if not exists call_bookings_email_idx on public.call_bookings (email);
alter table public.call_bookings enable row level security;
drop policy if exists "coaches read bookings" on public.call_bookings;
create policy "coaches read bookings" on public.call_bookings for select to authenticated using (public.is_coach());

-- One row per message, so nothing is sent twice. Keyed on the start time too, so a moved call gets fresh reminders.
create table if not exists public.call_messages (
  booking_id uuid not null references public.call_bookings (id) on delete cascade,
  kind       text not null,
  starts_at  timestamptz not null,
  sent_at    timestamptz not null default now(),
  primary key (booking_id, kind, starts_at)
);
alter table public.call_messages enable row level security;
drop policy if exists "coaches read call messages" on public.call_messages;
create policy "coaches read call messages" on public.call_messages for select to authenticated using (public.is_coach());

-- Each coach's private calendar address, read only to see when they're busy. No policies on purpose: no browser can read it.
create table if not exists public.call_feeds (
  coach      text primary key,
  url        text not null,
  busy       jsonb not null default '[]'::jsonb,   -- [[start, end], ...] in milliseconds. No titles are kept.
  fetched_at timestamptz,
  error      text
);
alter table public.call_feeds enable row level security;
