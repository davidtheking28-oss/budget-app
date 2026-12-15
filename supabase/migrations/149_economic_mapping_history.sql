create table public.economic_mapping_history (
  id bigint generated always as identity primary key,
  advisor_id uuid not null,
  client_id uuid not null,
  op text not null,
  row_data jsonb not null,
  saved_at timestamptz not null default now()
);

create index economic_mapping_history_client_saved_idx on public.economic_mapping_history (advisor_id, client_id, saved_at desc);

alter table public.economic_mapping_history enable row level security;
revoke all on public.economic_mapping_history from anon, authenticated;

create function public.snapshot_economic_mapping() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  keep boolean;
begin
  if tg_op = 'DELETE' then
    keep := true;
  else
    keep := length(to_jsonb(new)::text) < length(to_jsonb(old)::text) * 0.8
      or (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at')
        and not exists (
          select 1 from public.economic_mapping_history h
          where h.advisor_id = old.advisor_id and h.client_id = old.client_id and h.saved_at > now() - interval '10 minutes'
        );
  end if;

  if keep then
    insert into public.economic_mapping_history (advisor_id, client_id, op, row_data)
    values (old.advisor_id, old.client_id, tg_op, to_jsonb(old));
    delete from public.economic_mapping_history
    where advisor_id = old.advisor_id and client_id = old.client_id and saved_at < now() - interval '180 days';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

revoke all on function public.snapshot_economic_mapping() from public, anon, authenticated;

create trigger economic_mapping_history
before update or delete on public.economic_mappings
for each row execute function public.snapshot_economic_mapping();

select cron.schedule(
  'economic-mapping-history-cleanup',
  '23 2 * * *',
  $$delete from public.economic_mapping_history where saved_at < now() - interval '180 days'$$
);
