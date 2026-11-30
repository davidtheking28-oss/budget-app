create table public.budget_history (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  op text not null,
  row_data jsonb not null,
  saved_at timestamptz not null default now()
);

create index budget_history_user_saved_idx on public.budget_history (user_id, saved_at desc);

alter table public.budget_history enable row level security;
revoke all on public.budget_history from anon, authenticated;

create function public.snapshot_budget_data() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  keep boolean;
begin
  if tg_op = 'DELETE' then
    keep := true;
  else
    keep := length(to_jsonb(new)::text) < length(to_jsonb(old)::text) * 0.8
      or not exists (
        select 1 from public.budget_history h
        where h.user_id = old.user_id and h.saved_at > now() - interval '10 minutes'
      );
  end if;

  if keep then
    insert into public.budget_history (user_id, op, row_data)
    values (old.user_id, tg_op, to_jsonb(old));
    delete from public.budget_history
    where user_id = old.user_id and saved_at < now() - interval '30 days';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

revoke all on function public.snapshot_budget_data() from public, anon, authenticated;

create trigger budget_data_history
before update or delete on public.budget_data
for each row execute function public.snapshot_budget_data();
