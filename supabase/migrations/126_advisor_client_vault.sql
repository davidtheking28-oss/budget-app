create table public.advisor_client_vault (
  id bigint generated always as identity primary key,
  advisor_id uuid not null,
  client_id uuid,
  client_email text,
  profile jsonb not null,
  deal jsonb,
  saved_at timestamptz not null default now()
);

create index advisor_client_vault_advisor_idx on public.advisor_client_vault (advisor_id);

alter table public.advisor_client_vault enable row level security;
revoke all on public.advisor_client_vault from anon, authenticated;

create function public.vault_advisor_client() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(nullif(old.client_email, ''), old.invited_email));
  v_deal jsonb;
begin
  if old.advisor_id is null or (old.client_id is null and v_email is null) then
    return old;
  end if;
  select to_jsonb(d) into v_deal from public.advisor_client_deals d where d.link_id = old.id;
  if v_deal is null and old.background is null and not coalesce(old.is_vip, false)
     and coalesce(old.tags, '[]'::jsonb) = '[]'::jsonb then
    return old;
  end if;
  delete from public.advisor_client_vault h
  where h.advisor_id = old.advisor_id and (h.client_id = old.client_id or h.client_email = v_email);
  insert into public.advisor_client_vault (advisor_id, client_id, client_email, profile, deal)
  values (old.advisor_id, old.client_id, v_email,
    jsonb_build_object('name', old.name, 'phone', old.phone, 'background', old.background, 'tags', old.tags, 'is_vip', old.is_vip),
    v_deal);
  return old;
end $$;

create function public.unvault_advisor_client() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.advisor_client_vault;
begin
  if new.advisor_id is null then
    return new;
  end if;
  select * into v from public.advisor_client_vault h
  where h.advisor_id = new.advisor_id
    and (h.client_id = new.client_id
      or ((h.client_id is null or new.client_id is null)
        and h.client_email = lower(coalesce(nullif(new.client_email, ''), new.invited_email))))
  order by h.saved_at desc limit 1;
  if v.id is null then
    return new;
  end if;
  update public.advisor_clients c set
    name = coalesce(nullif(v.profile->>'name', ''), c.name),
    phone = coalesce(nullif(v.profile->>'phone', ''), c.phone),
    background = coalesce(c.background, v.profile->>'background'),
    is_vip = coalesce((v.profile->>'is_vip')::boolean, c.is_vip),
    tags = coalesce(nullif(v.profile->'tags', 'null'::jsonb), c.tags)
  where c.id = new.id;
  if v.deal is not null then
    insert into public.advisor_client_deals
    select * from jsonb_populate_record(null::public.advisor_client_deals, v.deal || jsonb_build_object('link_id', new.id))
    on conflict (link_id) do nothing;
  end if;
  delete from public.advisor_client_vault where id = v.id;
  return new;
end $$;

revoke all on function public.vault_advisor_client() from public, anon, authenticated;
revoke all on function public.unvault_advisor_client() from public, anon, authenticated;

create trigger advisor_clients_vault
before delete on public.advisor_clients
for each row execute function public.vault_advisor_client();

create trigger advisor_clients_unvault
after insert on public.advisor_clients
for each row execute function public.unvault_advisor_client();
