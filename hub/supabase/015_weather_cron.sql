-- 015_weather_cron: run weather-sync every 2 minutes (alerts every run, forecast every 30 minutes inside the function).
-- Uses the project's public anon key, the same one shipped in the browser apps. Legacy keys retire in early 2027:
-- switch this header then, along with the inventory app.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule('weather-sync') where exists (select 1 from cron.job where jobname = 'weather-sync');
select cron.schedule('weather-sync', '*/2 * * * *', $$
  select net.http_post(
    url := 'https://rwwequdlmndyitlsyhjb.supabase.co/functions/v1/weather-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ3d2VxdWRsbW5keWl0bHN5aGpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM4MTAwOTMsImV4cCI6MjEwOTM4NjA5M30.9fuAdpH4LKgf1RkVh3ZY2OJJrpWiO5VqTpTCl_IR1zQ'),
    body := '{}'::jsonb
  );
$$);
