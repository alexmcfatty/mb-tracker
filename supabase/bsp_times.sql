-- Run once in the Supabase SQL editor (after coach_settings.sql).
-- Lets a signed-in student's app read one number from coach_settings (key 'bsp_times') and nothing else in that table.
-- The number is set in the database, not here. With no number set, the app leaves every BSP as typed.
-- To undo: drop function public.bsp_times();

create or replace function public.bsp_times()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric end
  from public.coach_settings where key = 'bsp_times'
$$;

revoke all on function public.bsp_times() from public, anon;
grant execute on function public.bsp_times() to authenticated;
