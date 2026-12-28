create or replace function public.advisor_mfa_ok() returns boolean
language sql stable security definer set search_path to 'public', 'auth'
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
$$;

create or replace function public.budget_data_freeze_owner() returns trigger
language plpgsql set search_path to ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.user_id is distinct from old.user_id then
    raise exception 'user_id is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger budget_data_freeze_owner before update of user_id on public.budget_data
  for each row execute function public.budget_data_freeze_owner();

do $do$
declare src text := pg_get_functiondef('public.join_household(text)'::regprocedure); fixed text;
begin
  fixed := replace(src, 'set member_id = auth.uid(),', 'set member_id = auth.uid(),
         invite_code = ''rotate'',');
  fixed := replace(fixed, 'and owner_id <> auth.uid();', 'and owner_id <> auth.uid()
     and not exists (select 1 from public.advisor_clients ac
                      where ac.client_id = households.owner_id and ac.advisor_id = auth.uid());');
  if fixed not like '%''rotate''%' or fixed not like '%advisor_clients ac%' then raise exception 'join_household changed'; end if;
  execute fixed;

  src := pg_get_functiondef('public.merchant_crowd()'::regprocedure);
  fixed := replace(src, 'n >= 2', 'n >= 3');
  if fixed = src then raise exception 'merchant_crowd changed'; end if;
  execute fixed;
end $do$;

alter table public.support_messages add column if not exists ip_hash text;

create or replace function public.support_messages_guard() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare
  recent int;
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  ip text := coalesce(nullif(btrim(headers ->> 'cf-connecting-ip'), ''), nullif(btrim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', -1)), ''), 'unknown');
begin
  if length(coalesce(new.body, '')) > 4000 then raise exception 'support message too long' using errcode = '22001'; end if;
  new.email := left(new.email, 254);
  new.topic := left(new.topic, 100);
  new.app := left(new.app, 60);
  new.ua := left(new.ua, 300);
  new.ip_hash := null;
  if new.user_id is null then
    new.ip_hash := encode(sha256(convert_to(ip, 'utf8')), 'hex');
    select count(*) into recent from public.support_messages where user_id is null and ip_hash = new.ip_hash and created_at > now() - interval '1 hour';
    if recent >= 5 then raise exception 'too many support messages, try again later' using errcode = '54000'; end if;
    select count(*) into recent from public.support_messages where user_id is null and created_at > now() - interval '1 hour';
    if recent >= 100 then raise exception 'too many support messages, try again later' using errcode = '54000'; end if;
  else
    select count(*) into recent from public.support_messages where user_id = new.user_id and created_at > now() - interval '1 hour';
    if recent >= 5 then raise exception 'too many support messages, try again later' using errcode = '54000'; end if;
  end if;
  return new;
end $$;

create or replace function public.client_document_file_count() returns bigint
language sql stable security definer set search_path to ''
as $$
  select count(*) from storage.objects where bucket_id = 'client-documents' and name like auth.uid()::text || '/%'
$$;
revoke execute on function public.client_document_file_count() from public, anon;
grant execute on function public.client_document_file_count() to authenticated;
alter policy "client adds own document files" on storage.objects
  with check (bucket_id = 'client-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.client_document_file_count()) < 450);
