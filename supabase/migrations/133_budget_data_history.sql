create table public.budget_data_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  saved_at timestamptz not null default now(),
  updated_by uuid,
  plan jsonb not null
);

create index budget_data_history_user_saved on public.budget_data_history (user_id, saved_at desc);

alter table public.budget_data_history enable row level security;

create or replace function public.budget_data_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.budgets is distinct from new.budgets
     or old.fixed_expenses is distinct from new.fixed_expenses
     or old.settings is distinct from new.settings
     or old.business->'budgets' is distinct from new.business->'budgets'
     or old.business->'fixed_expenses' is distinct from new.business->'fixed_expenses'
     or old.business->'settings' is distinct from new.business->'settings' then
    insert into public.budget_data_history (user_id, updated_by, plan)
    values (old.user_id, old.updated_by, jsonb_build_object(
      'budgets', old.budgets,
      'fixed_expenses', old.fixed_expenses,
      'settings', old.settings,
      'business', jsonb_build_object('budgets', old.business->'budgets', 'fixed_expenses', old.business->'fixed_expenses', 'settings', old.business->'settings'),
      'updated_at', old.updated_at
    ));
    delete from public.budget_data_history where user_id = old.user_id and saved_at < now() - interval '30 days';
  end if;
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.budget_data_keep_history() from public, anon, authenticated;

create trigger budget_data_keep_history
  after update on public.budget_data
  for each row execute function public.budget_data_keep_history();
