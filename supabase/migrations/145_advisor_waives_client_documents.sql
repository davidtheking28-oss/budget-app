alter table public.advisor_clients add column if not exists docs_waived boolean not null default false;
grant select (docs_waived), update (docs_waived) on public.advisor_clients to authenticated;
