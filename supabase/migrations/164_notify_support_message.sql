create or replace function public.notify_support_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://fnklrqxwyeibfptaxewf.supabase.co/functions/v1/budget-push?action=notify-support',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_secrets where key = 'push_cron_secret')
    ),
    body := jsonb_build_object(
      'id', new.id,
      'to', (select id from auth.users where email = 'davidtheking27@gmail.com')
    ),
    timeout_milliseconds := 30000
  );
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.notify_support_message() from public, anon, authenticated;

drop trigger if exists support_messages_notify on public.support_messages;
create trigger support_messages_notify after insert on public.support_messages
  for each row execute function public.notify_support_message();
