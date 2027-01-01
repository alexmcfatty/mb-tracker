-- Run once, last: after coach_checkins.sql and after deploying coach-buttons and coach-alerts.
-- Wednesday to Friday at 05:00 UTC (4pm in Sydney during daylight saving, 3pm otherwise). Copies the address and
-- public key from the existing coach-alerts-brief job, so no key needs pasting here.
select cron.unschedule(jobid) from cron.job where jobname = 'coach-alerts-checkins';
select cron.schedule('coach-alerts-checkins', '0 5 * * 3-5', replace(command, '{"mode":"brief"}', '{"mode":"checkins"}'))
from cron.job where jobname = 'coach-alerts-brief' and command like '%{"mode":"brief"}%';
