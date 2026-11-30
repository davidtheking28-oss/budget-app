create or replace function public.budget_salary_sources(sources jsonb, amount numeric) returns jsonb
language sql immutable set search_path = '' as $$
  with items as (
    select value, ordinality, (value->>'fromBusiness' = 'true' or value->>'name' = 'משכורת מהעסק') is true as linked
    from jsonb_array_elements(coalesce(sources, '[]'::jsonb)) with ordinality
  )
  select coalesce((select jsonb_agg(value order by ordinality) from items where not linked), '[]'::jsonb)
    || case when amount > 0 then jsonb_build_array(
         coalesce((select value from items where linked order by ordinality limit 1), '{}'::jsonb)
         || jsonb_build_object('name', 'משכורת מהעסק', 'amount', amount, 'fromBusiness', true))
       else '[]'::jsonb end
$$;

create or replace function public.budget_salary_settings(settings jsonb, business jsonb, month text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  salary numeric := 0;
  result jsonb := coalesce(settings, '{}'::jsonb);
  history jsonb := result->'incomeHistory';
  linked boolean;
  entry text;
begin
  select case when item->>'amount' ~ '^\d+(\.\d+)?$' then (item->>'amount')::numeric else 0 end into salary
  from jsonb_array_elements(case when jsonb_typeof(business->'fixed_expenses') = 'array' then business->'fixed_expenses' else '[]'::jsonb end) item
  where item->>'id' = 'משכורת לחשבון הבית' limit 1;
  salary := coalesce(salary, 0);
  linked := jsonb_path_exists(result, '$.incomeSources[*] ? (@.fromBusiness == true)')
    or jsonb_path_exists(result, '$.incomeHistory.*[*] ? (@.fromBusiness == true)');
  if salary <= 0 and not linked then
    return settings;
  end if;
  if history is null or jsonb_typeof(history) <> 'object' then
    history := jsonb_build_object('0000-00', public.budget_salary_sources(result->'incomeSources', 0));
  end if;
  if not history ? month then
    history := history || jsonb_build_object(month, coalesce(
      (select value from jsonb_each(history) where key < month order by key desc limit 1),
      result->'incomeSources', '[]'::jsonb));
  end if;
  for entry in select key from jsonb_each(history) where key >= month loop
    history := history || jsonb_build_object(entry, public.budget_salary_sources(history->entry, salary));
  end loop;
  return result || jsonb_build_object('incomeHistory', history, 'incomeSources', history->month);
end
$$;

create or replace function public.budget_business_salary() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.settings := public.budget_salary_settings(new.settings, new.business, to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM'));
  return new;
end
$$;

revoke all on function public.budget_salary_sources(jsonb, numeric) from public, anon;
revoke all on function public.budget_salary_settings(jsonb, jsonb, text) from public, anon;
grant execute on function public.budget_salary_sources(jsonb, numeric) to authenticated, service_role;
grant execute on function public.budget_salary_settings(jsonb, jsonb, text) to authenticated, service_role;

create trigger budget_data_business_salary before insert or update on public.budget_data
for each row execute function public.budget_business_salary();
