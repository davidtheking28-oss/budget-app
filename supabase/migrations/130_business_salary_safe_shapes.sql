create or replace function public.budget_salary_sources(sources jsonb, amount numeric) returns jsonb
language sql immutable set search_path = '' as $$
  with items as (
    select value, ordinality, (value->>'fromBusiness' = 'true' or value->>'name' = 'משכורת מהעסק') is true as linked
    from jsonb_array_elements(case when jsonb_typeof(sources) = 'array' then sources else '[]'::jsonb end) with ordinality
  )
  select coalesce((select jsonb_agg(value order by ordinality) from items where not linked), '[]'::jsonb)
    || case when amount > 0 then jsonb_build_array(
         coalesce((select value from items where linked order by ordinality limit 1), '{}'::jsonb)
         || jsonb_build_object('name', 'משכורת מהעסק', 'amount', amount, 'fromBusiness', true))
       else '[]'::jsonb end
$$;

create or replace function public.budget_business_salary() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.settings := public.budget_salary_settings(new.settings, new.business, to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM'));
  return new;
exception when others then
  raise warning 'budget_business_salary skipped: %', sqlerrm;
  return new;
end
$$;
