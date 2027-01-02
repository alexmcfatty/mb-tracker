-- Run once in the Supabase SQL editor, after deploying the book-call function. Sends the reminders, every 5 minutes.
-- Replace YOUR_ANON_KEY with the project's public anon key, the same one the join page uses. Do not paste it back into this file.
select cron.unschedule(jobid) from cron.job where jobname = 'call-reminders';
select cron.schedule('call-reminders', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/book-call',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'YOUR_ANON_KEY', 'Authorization', 'Bearer YOUR_ANON_KEY'),
    body := '{"action":"remind"}'::jsonb);
$$);
