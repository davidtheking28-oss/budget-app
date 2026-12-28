create or replace function public.block_oauth_writes() returns void
language plpgsql
set search_path to ''
as $$
begin
  if (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id') is not null
     and (current_setting('request.method', true) in ('GET', 'HEAD')
          and current_setting('request.path', true) ~ '^(/rest/v1)?/?(budget_data|households|advisors|advisor_clients|advisor_tasks|advisor_meetings)$') is not true then
    raise exception 'read only connection' using errcode = '42501';
  end if;
end $$;

create policy "no connector access" on public.advisor_client_deals as restrictive for all to public
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);

create policy "no connector access" on public.economic_mappings as restrictive for all to public
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);

create policy "no connector access" on storage.objects as restrictive for all to public
  using (((select auth.jwt()) ->> 'client_id') is null)
  with check (((select auth.jwt()) ->> 'client_id') is null);
