create or replace function public.budget_keep_marks(new_list jsonb, old_list jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(new_list) is distinct from 'array' or jsonb_typeof(old_list) is distinct from 'array' then new_list
  else coalesce((
    select jsonb_agg(
      case when jsonb_typeof(item) = 'object' and not item ? 'ofBusiness' and mark is not null
           then item || jsonb_build_object('ofBusiness', mark) else item end
      order by position)
    from jsonb_array_elements(new_list) with ordinality as n(item, position)
    left join lateral (
      select o->'ofBusiness' as mark from jsonb_array_elements(old_list) o
      where jsonb_typeof(o) = 'object' and o->>'name' = item->>'name' and o ? 'ofBusiness'
      limit 1
    ) previous on true
  ), '[]'::jsonb) end
$$;

create or replace function public.budget_keep_of_business() returns trigger
language plpgsql set search_path = '' as $$
declare
  history jsonb := new.settings->'incomeHistory';
  entry text;
begin
  if jsonb_typeof(new.settings) is distinct from 'object' or jsonb_typeof(old.settings) is distinct from 'object'
     or not jsonb_path_exists(old.settings, '$.**.ofBusiness') then
    return new;
  end if;
  if new.settings ? 'incomeSources' then
    new.settings := jsonb_set(new.settings, '{incomeSources}',
      public.budget_keep_marks(new.settings->'incomeSources', old.settings->'incomeSources'));
  end if;
  if jsonb_typeof(history) = 'object' then
    for entry in select jsonb_object_keys(history) loop
      history := jsonb_set(history, array[entry], public.budget_keep_marks(history->entry,
        coalesce(old.settings->'incomeHistory'->entry, old.settings->'incomeSources')));
    end loop;
    new.settings := jsonb_set(new.settings, '{incomeHistory}', history);
  end if;
  return new;
end
$$;

revoke all on function public.budget_keep_marks(jsonb, jsonb) from public, anon;
revoke all on function public.budget_keep_of_business() from public, anon;
grant execute on function public.budget_keep_marks(jsonb, jsonb) to authenticated, service_role;

drop trigger if exists budget_data_keep_of_business on public.budget_data;
create trigger budget_data_keep_of_business before update of settings on public.budget_data
for each row execute function public.budget_keep_of_business();
