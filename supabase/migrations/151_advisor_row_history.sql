create table public.advisor_row_history (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_key text not null,
  op text not null,
  row_data jsonb not null,
  changed_by uuid,
  saved_at timestamptz not null default now()
);

create index advisor_row_history_row_idx on public.advisor_row_history (table_name, row_key, saved_at desc);
create index advisor_row_history_saved_idx on public.advisor_row_history (saved_at);

alter table public.advisor_row_history enable row level security;
revoke all on public.advisor_row_history from anon, authenticated;

create function public.snapshot_advisor_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_json jsonb := to_jsonb(old);
  key text := coalesce(old_json->>'id', old_json->>'link_id');
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') is not distinct from (old_json - 'updated_at') then
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from public.advisor_row_history h
    where h.table_name = tg_table_name and h.row_key = key and h.saved_at > now() - interval '10 minutes'
  ) and length(to_jsonb(new)::text) >= length(old_json::text) * 0.8 then
    return new;
  end if;
  insert into public.advisor_row_history (table_name, row_key, op, row_data, changed_by)
  values (tg_table_name, key, tg_op, old_json, auth.uid());
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

revoke all on function public.snapshot_advisor_row() from public, anon, authenticated;

create trigger advisor_client_deals_history before update or delete on public.advisor_client_deals for each row execute function public.snapshot_advisor_row();
create trigger advisor_clients_history before update or delete on public.advisor_clients for each row execute function public.snapshot_advisor_row();
create trigger advisor_notes_history before update or delete on public.advisor_notes for each row execute function public.snapshot_advisor_row();
create trigger advisor_meetings_history before update or delete on public.advisor_meetings for each row execute function public.snapshot_advisor_row();
create trigger advisor_tasks_history before update or delete on public.advisor_tasks for each row execute function public.snapshot_advisor_row();
create trigger advisor_biz_records_history before update or delete on public.advisor_biz_records for each row execute function public.snapshot_advisor_row();
create trigger advisor_leads_history before update or delete on public.advisor_leads for each row execute function public.snapshot_advisor_row();
create trigger advisor_prospects_history before update or delete on public.advisor_prospects for each row execute function public.snapshot_advisor_row();
create trigger advisor_families_history before update or delete on public.advisor_families for each row execute function public.snapshot_advisor_row();
create trigger households_history before update or delete on public.households for each row execute function public.snapshot_advisor_row();

select cron.schedule(
  'advisor-row-history-cleanup',
  '29 2 * * *',
  $$delete from public.advisor_row_history where saved_at < now() - interval '180 days'$$
);
