do $$
declare
  t record;
  n text;
begin
  for t in
    select c.oid::regclass as rel, c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  loop
    if t.relname not in ('client_errors', 'support_messages') then
      execute format('revoke insert, update, delete, truncate, references, trigger on %s from anon', t.rel);
    end if;
    if t.relname ~ '_backup_' or t.relname in ('trades_restored_20260820', 'app_secrets', 'flex_sync_log', 'stop_alert_state', 'broker_reconcile_accepted', 'push_log') then
      execute format('revoke all on %s from anon, authenticated', t.rel);
    end if;
  end loop;
  foreach n in array array['trades', 'missed_opportunities', 'investments', 'investment_holdings', 'personal_experiments', 'portfolios', 'user_settings', 'broker_balances', 'flex_statement_cache']
  loop
    execute format('create policy "no connector access" on public.%I as restrictive for all to public using (((select auth.jwt()) ->> ''client_id'') is null) with check (((select auth.jwt()) ->> ''client_id'') is null)', n);
  end loop;
end $$;
