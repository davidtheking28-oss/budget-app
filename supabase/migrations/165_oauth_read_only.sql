create or replace function public.block_oauth_writes() returns void
language plpgsql
set search_path to ''
as $$
begin
  if (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id') is not null
     and current_setting('request.method', true) not in ('GET', 'HEAD') then
    raise exception 'read only connection' using errcode = '42501';
  end if;
end $$;
grant execute on function public.block_oauth_writes() to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'public.block_oauth_writes';
notify pgrst, 'reload config';
