create index if not exists client_errors_created_idx on public.client_errors (created_at);
create index if not exists client_errors_user_created_idx on public.client_errors (user_id, created_at);
create index if not exists support_messages_created_idx on public.support_messages (created_at);
create index if not exists support_messages_user_created_idx on public.support_messages (user_id, created_at);

create or replace function public.limit_client_errors_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.kind := left(new.kind, 40);
  new.message := left(new.message, 2000);
  new.source := left(new.source, 500);
  new.stack := left(new.stack, 8000);
  new.app := left(new.app, 20);
  new.ua := left(new.ua, 500);
  if new.user_id is null then
    if (select count(*) from public.client_errors where user_id is null and created_at > now() - interval '1 minute') >= 120 then
      raise exception 'rate limited' using errcode = 'P0001';
    end if;
  else
    if (select count(*) from public.client_errors where user_id = new.user_id and created_at > now() - interval '1 minute') >= 60 then
      raise exception 'rate limited' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.limit_support_messages_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.topic := left(new.topic, 40);
  new.email := left(new.email, 320);
  new.body := left(new.body, 4000);
  new.app := left(new.app, 20);
  new.ua := left(new.ua, 500);
  if new.user_id is null then
    if (select count(*) from public.support_messages where user_id is null and created_at > now() - interval '1 hour') >= 30 then
      raise exception 'rate limited' using errcode = 'P0001';
    end if;
  else
    if (select count(*) from public.support_messages where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
      raise exception 'rate limited' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.limit_client_errors_insert() from public, anon, authenticated;
revoke all on function public.limit_support_messages_insert() from public, anon, authenticated;

drop trigger if exists client_errors_limit on public.client_errors;
create trigger client_errors_limit before insert on public.client_errors
  for each row execute function public.limit_client_errors_insert();

drop trigger if exists support_messages_limit on public.support_messages;
create trigger support_messages_limit before insert on public.support_messages
  for each row execute function public.limit_support_messages_insert();
