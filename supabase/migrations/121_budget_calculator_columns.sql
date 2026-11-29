alter table public.budget_data
  add column if not exists education jsonb default '[]'::jsonb,
  add column if not exists grooming jsonb default '[]'::jsonb,
  add column if not exists events jsonb default '[]'::jsonb,
  add column if not exists "annualExpenses" jsonb default '[]'::jsonb;
notify pgrst, 'reload schema';
