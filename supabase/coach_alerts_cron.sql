-- Run once in the Supabase SQL editor, after deploying the coach-alerts function.
-- Schedules the three jobs. Replace YOUR_ANON_KEY with the project's public anon key (Project Settings > API);
-- it is the same public key the join page uses. Do not paste it back into this file.
-- The site check runs once a day at 20:30 UTC and the daily brief at 21:00 UTC (8am in Sydney during daylight saving, 7am otherwise).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname in ('coach-alerts-scan', 'coach-alerts-brief', 'coach-alerts-smoke');

select cron.schedule('coach-alerts-scan', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/coach-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'YOUR_ANON_KEY', 'Authorization', 'Bearer YOUR_ANON_KEY'),
    body := '{"mode":"scan"}'::jsonb);
$$);

select cron.schedule('coach-alerts-smoke', '30 20 * * *', $$
  select net.http_post(
    url := 'https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/coach-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'YOUR_ANON_KEY', 'Authorization', 'Bearer YOUR_ANON_KEY'),
    body := '{"mode":"smoke"}'::jsonb);
$$);

select cron.schedule('coach-alerts-brief', '0 21 * * *', $$
  select net.http_post(
    url := 'https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/coach-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'YOUR_ANON_KEY', 'Authorization', 'Bearer YOUR_ANON_KEY'),
    body := '{"mode":"brief"}'::jsonb);
$$);
