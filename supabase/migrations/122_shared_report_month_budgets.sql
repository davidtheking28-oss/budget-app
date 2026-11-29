create or replace function public.get_shared_report(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_share public.report_shares%rowtype;
  v_row public.budget_data%rowtype;
  v_advisor record;
  v_client_email text;
  v_data jsonb;
  v_month_prefix text;
  v_tx jsonb;
  v_filtered_tx jsonb;
  v_budgets jsonb;
  v_history jsonb;
  v_now text;
  v_month text;
begin
  select * into v_share from public.report_shares
    where id = p_token and revoked_at is null and expires_at > now();
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if not exists (select 1 from public.advisor_clients where advisor_id = v_share.advisor_id and client_id = v_share.client_id and status = 'active') then
    return jsonb_build_object('found', false);
  end if;

  select * into v_row from public.budget_data where user_id = v_share.client_id;
  select display_name, logo_url, brand_color into v_advisor from public.advisors where user_id = v_share.advisor_id;
  select client_email into v_client_email from public.advisor_clients
    where advisor_id = v_share.advisor_id and client_id = v_share.client_id
    limit 1;

  v_month_prefix := v_share.year || '-' || lpad((v_share.month + 1)::text, 2, '0');
  v_month := v_month_prefix;
  v_now := to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM');

  v_tx := case when v_share.budget_mode = 'business'
    then coalesce(v_row.business -> 'transactions', '[]'::jsonb)
    else coalesce(v_row.transactions, '[]'::jsonb) end;

  select coalesce(jsonb_agg(elem), '[]'::jsonb) into v_filtered_tx
    from jsonb_array_elements(v_tx) elem
    where elem ->> 'date' like v_month_prefix || '%';

  if v_share.budget_mode = 'business' then
    v_budgets := coalesce(v_row.business -> 'budgets', '{}'::jsonb);
    v_history := v_row.business -> 'settings' -> 'planHistory' -> 'budgets';
  else
    v_budgets := coalesce(v_row.budgets, '{}'::jsonb);
    v_history := v_row.settings -> 'planHistory' -> 'budgets';
  end if;

  if v_month <> v_now and jsonb_typeof(v_history) = 'object' then
    select coalesce(jsonb_object_agg(c.cat, a.amount) filter (where a.amount > 0), '{}'::jsonb) into v_budgets
      from (select jsonb_object_keys(v_budgets) as cat union select jsonb_object_keys(v_history)) c
      cross join lateral (select case
        when v_history -> c.cat is not null and (v_month < v_now or exists (select 1 from jsonb_object_keys(v_history -> c.cat) k where k > v_now and k <= v_month))
        then coalesce((select (e.value #>> '{}')::numeric from jsonb_each(v_history -> c.cat) e where e.key <= v_month order by e.key desc limit 1), 0)
        else coalesce((v_budgets ->> c.cat)::numeric, 0) end as amount) a;
  end if;

  v_data := jsonb_build_object(
    'budgets', v_budgets,
    'transactions', v_filtered_tx,
    'goals', case when v_share.budget_mode = 'business'
      then coalesce(v_row.business -> 'goals', '[]'::jsonb)
      else coalesce(v_row.goals, '[]'::jsonb) end
  );

  return jsonb_build_object(
    'found', true,
    'year', v_share.year,
    'month', v_share.month,
    'client_email', v_client_email,
    'advisor_display_name', v_advisor.display_name,
    'advisor_logo_url', v_advisor.logo_url,
    'advisor_brand_color', v_advisor.brand_color,
    'data', v_data
  );
end;
$function$;
