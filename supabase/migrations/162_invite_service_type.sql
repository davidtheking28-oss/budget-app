alter table public.advisor_invites add column service_type text not null default 'economic' check (service_type in ('economic', 'business'));

create function public.apply_invite_service_type()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_type text;
begin
  select service_type into v_type from public.advisor_invites
    where advisor_id = new.advisor_id and client_id = new.client_id
    order by created_at desc limit 1;
  if v_type is null or not exists (select 1 from public.advisor_clients where id = new.id) then return null; end if;
  insert into public.advisor_client_deals (link_id, advisor_id, journey)
    values (new.id, new.advisor_id, jsonb_build_object('type', v_type))
    on conflict (link_id) do update
      set journey = public.advisor_client_deals.journey || jsonb_build_object('type', v_type)
      where public.advisor_client_deals.journey->>'type' is null;
  return null;
end;
$$;

revoke all on function public.apply_invite_service_type() from public, anon, authenticated;

create constraint trigger advisor_clients_invite_service_type
  after update of status on public.advisor_clients
  deferrable initially deferred
  for each row
  when (new.status = 'active' and old.status is distinct from 'active')
  execute function public.apply_invite_service_type();
