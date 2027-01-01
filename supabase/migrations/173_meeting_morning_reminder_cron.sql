select cron.schedule('push-meetings-morning', '0 5,6 * * *', $$
  select net.http_post(
    url := 'https://fnklrqxwyeibfptaxewf.supabase.co/functions/v1/budget-push?action=meetings-today',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where key = 'push_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where extract(hour from now() at time zone 'Asia/Jerusalem') = 8;
$$);
