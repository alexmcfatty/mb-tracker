-- Run once, after deploying the odds-feed function. Asks it every 5 minutes to look for bets worth a phone alert.
-- While alerts are off (the Odds tab's settings) the function stops straight away and the odds feed is never called.
-- It borrows the address and public key from the coach-alerts-scan job, so no key is written here.
select cron.unschedule(jobid) from cron.job where jobname = 'odds-watch';
select cron.schedule('odds-watch', '*/5 * * * *',
  replace(replace(command, '/functions/v1/coach-alerts', '/functions/v1/odds-feed'), '{"mode":"scan"}', '{"watch":{"run":true}}'))
from cron.job where jobname = 'coach-alerts-scan';
