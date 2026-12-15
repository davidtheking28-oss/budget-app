create function public.advisor_client_history(p_client uuid, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_adv uuid := auth.uid();
  v_link uuid;
  v_limit int := least(greatest(coalesce(p_limit, 60), 1), 200);
begin
  if v_adv is null or not public.is_advisor() or not public.advisor_mfa_ok() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select id into v_link from public.advisor_clients where advisor_id = v_adv and client_id = p_client and status = 'active' limit 1;
  if v_link is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'mapping', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.saved_at desc) from (
        select id, saved_at, op,
          jsonb_array_length(coalesce(row_data->'transactions', '[]'::jsonb)) as transactions,
          row_data->'auto_frozen'->'amounts' as frozen
        from public.economic_mapping_history
        where advisor_id = v_adv and client_id = p_client
        order by saved_at desc limit v_limit
      ) x), '[]'::jsonb),
    'budget', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.saved_at desc) from (
        select id, saved_at, op,
          row_data->'loans' as loans,
          jsonb_array_length(coalesce(row_data->'payments', '[]'::jsonb)) as payments,
          jsonb_array_length(coalesce(row_data->'subscriptions', '[]'::jsonb)) as subscriptions,
          jsonb_array_length(coalesce(row_data->'insurances', '[]'::jsonb)) as insurances,
          jsonb_array_length(coalesce(row_data->'assets', '[]'::jsonb)) as assets
        from public.budget_history
        where user_id = p_client
        order by saved_at desc limit v_limit
      ) x), '[]'::jsonb),
    'records', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.saved_at desc) from (
        select id, saved_at, op, table_name, changed_by,
          left(coalesce(row_data->>'title', row_data->>'name', row_data->>'notes', row_data->>'text', ''), 80) as label,
          row_data->>'price' as price, row_data->>'payment_status' as payment_status
        from public.advisor_row_history
        where row_data->>'advisor_id' = v_adv::text
          and (row_data->>'client_id' = p_client::text or (table_name = 'advisor_client_deals' and row_key = v_link::text))
          and table_name in ('advisor_client_deals', 'advisor_notes', 'advisor_meetings', 'advisor_tasks')
        order by saved_at desc limit v_limit
      ) x), '[]'::jsonb)
  );
end $$;

create function public.advisor_mapping_history_row(p_client uuid, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_adv uuid := auth.uid();
  v_row jsonb;
begin
  if v_adv is null or not public.is_advisor() or not public.advisor_mfa_ok() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.advisor_clients where advisor_id = v_adv and client_id = p_client and status = 'active') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select row_data into v_row from public.economic_mapping_history where id = p_id and advisor_id = v_adv and client_id = p_client;
  return v_row;
end $$;

revoke all on function public.advisor_client_history(uuid, int) from public, anon;
revoke all on function public.advisor_mapping_history_row(uuid, bigint) from public, anon;
grant execute on function public.advisor_client_history(uuid, int) to authenticated;
grant execute on function public.advisor_mapping_history_row(uuid, bigint) to authenticated;

create function public.purge_user_history(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.budget_history where user_id = p_user;
  delete from public.budget_data_history where user_id = p_user;
  delete from public.economic_mapping_history where client_id = p_user or advisor_id = p_user;
  delete from public.advisor_row_history where row_data->>'client_id' = p_user::text or row_data->>'advisor_id' = p_user::text or row_data->>'user_id' = p_user::text or row_data->>'owner_id' = p_user::text or row_data->>'member_id' = p_user::text;
$$;

revoke all on function public.purge_user_history(uuid) from public, anon, authenticated;
grant execute on function public.purge_user_history(uuid) to service_role;

create function public.thin_history() returns void
language sql security definer set search_path = '' as $$
  delete from public.budget_history h
  where h.saved_at < now() - interval '30 days' and h.op <> 'DELETE'
    and exists (select 1 from public.budget_history n where n.user_id = h.user_id and n.saved_at::date = h.saved_at::date and n.id > h.id);
  delete from public.economic_mapping_history h
  where h.saved_at < now() - interval '30 days' and h.op <> 'DELETE'
    and exists (select 1 from public.economic_mapping_history n where n.advisor_id = h.advisor_id and n.client_id = h.client_id and n.saved_at::date = h.saved_at::date and n.id > h.id);
  delete from public.advisor_row_history h
  where h.saved_at < now() - interval '30 days' and h.op <> 'DELETE'
    and exists (select 1 from public.advisor_row_history n where n.table_name = h.table_name and n.row_key = h.row_key and n.saved_at::date = h.saved_at::date and n.id > h.id);
$$;

revoke all on function public.thin_history() from public, anon, authenticated;

select cron.schedule('history-thinning', '41 2 * * *', $$select public.thin_history()$$);
