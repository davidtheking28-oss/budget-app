create or replace function public.snapshot_advisor_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_json jsonb := to_jsonb(old);
  key text := coalesce(old_json->>'id', old_json->>'link_id', old_json->>'advisor_id' || ':' || coalesce(old_json->>'merchant', ''), old_json->>'user_id');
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

create trigger advisor_merchant_rules_history before update or delete on public.advisor_merchant_rules for each row execute function public.snapshot_advisor_row();
create trigger advisors_history before update or delete on public.advisors for each row execute function public.snapshot_advisor_row();
create trigger advisor_client_archive_history before update or delete on public.advisor_client_archive for each row execute function public.snapshot_advisor_row();
create trigger report_shares_history before update or delete on public.report_shares for each row execute function public.snapshot_advisor_row();
