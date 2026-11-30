create or replace function public.budget_salary_sources(sources jsonb, amount numeric) returns jsonb
language sql immutable set search_path = '' as $$
  with items as (
    select value, ordinality, (value->>'fromBusiness' = 'true' or value->>'name' = 'משכורת מהעסק') is true as linked
    from jsonb_array_elements(case when jsonb_typeof(sources) = 'array' then sources else '[]'::jsonb end) with ordinality
  )
  select coalesce((select jsonb_agg(value order by ordinality) from items where not linked), '[]'::jsonb)
    || case when amount > 0 then jsonb_build_array(
         jsonb_build_object('day', '')
         || coalesce((select value from items where linked order by ordinality limit 1), '{}'::jsonb)
         || jsonb_build_object('name', 'משכורת מהעסק', 'amount', amount, 'fromBusiness', true))
       else '[]'::jsonb end
$$;

create or replace function public.budget_salary_settings(settings jsonb, business jsonb, month text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  live numeric := 0;
  current_amount numeric;
  result jsonb := case when jsonb_typeof(settings) = 'object' then settings else '{}'::jsonb end;
  history jsonb := result->'incomeHistory';
  series jsonb := business#>'{settings,planHistory,fixed,משכורת לחשבון הבית}';
  applied text := coalesce(business#>>'{settings,planApplied}', month);
  planned boolean;
  linked boolean;
  entry text;
  amount numeric;
begin
  select case when item->>'amount' ~ '^\d+(\.\d+)?$' then (item->>'amount')::numeric else 0 end into live
  from jsonb_array_elements(case when jsonb_typeof(business->'fixed_expenses') = 'array' then business->'fixed_expenses' else '[]'::jsonb end) item
  where item->>'id' = 'משכורת לחשבון הבית' limit 1;
  live := coalesce(live, 0);
  if jsonb_typeof(series) is distinct from 'object' then
    series := '{}'::jsonb;
  end if;
  current_amount := live;
  if exists (select 1 from jsonb_object_keys(series) k where k > applied and k <= month)
     and live = coalesce((select value::numeric from jsonb_each_text(series) where key <= applied order by key desc limit 1), 0) then
    current_amount := coalesce((select value::numeric from jsonb_each_text(series) where key <= month order by key desc limit 1), 0);
  end if;
  planned := exists (select 1 from jsonb_each_text(series) where key > month and value::numeric > 0);
  linked := jsonb_path_exists(result, '$.incomeSources[*] ? (@.fromBusiness == true)')
    or jsonb_path_exists(result, '$.incomeHistory.*[*] ? (@.fromBusiness == true)')
    or (business is not null and (jsonb_path_exists(result, '$.incomeSources[*] ? (@.name == "משכורת מהעסק")')
      or jsonb_path_exists(result, '$.incomeHistory.*[*] ? (@.name == "משכורת מהעסק")')));
  if current_amount <= 0 and not planned and not linked then
    return settings;
  end if;
  if history is null or jsonb_typeof(history) <> 'object' then
    history := '{}'::jsonb;
  end if;
  if not history ? '0000-00' then
    history := history || jsonb_build_object('0000-00', public.budget_salary_sources(result->'incomeSources', 0));
  end if;
  for entry in
    select k from (select month as k union select k from jsonb_object_keys(series) k where k > month) months order by k
  loop
    if not history ? entry then
      history := history || jsonb_build_object(entry, coalesce(
        (select value from jsonb_each(history) where key < entry order by key desc limit 1), '[]'::jsonb));
    end if;
  end loop;
  for entry in select key from jsonb_each(history) where key >= month loop
    amount := current_amount;
    if exists (select 1 from jsonb_object_keys(series) k where k > month and k <= entry) then
      amount := coalesce((select value::numeric from jsonb_each_text(series) where key <= entry order by key desc limit 1), 0);
    end if;
    history := history || jsonb_build_object(entry, public.budget_salary_sources(history->entry, amount));
  end loop;
  return result || jsonb_build_object('incomeHistory', history, 'incomeSources', history->month);
end
$$;
