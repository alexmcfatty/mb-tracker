-- Run once in the Supabase SQL editor (after leads.sql, which creates is_coach()).
-- Remembers which coach alerts have already been sent, so nothing is sent twice. Only the coach-alerts
-- Edge Function (service role) reads and writes it. Which alerts are on lives in coach_settings, key 'alerts'.

create table if not exists public.coach_alert_log (
  key     text primary key,
  sent_at timestamptz not null default now(),
  note    text
);

alter table public.coach_alert_log enable row level security;
-- No policies on purpose: nobody can read or write it from the browser.

create index if not exists coach_alert_log_sent_idx on public.coach_alert_log (sent_at);
