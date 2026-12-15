do $$
declare
  fn text;
  def text;
begin
  foreach fn in array array['snapshot_budget_data', 'budget_data_keep_history'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = fn and p.pronamespace = 'public'::regnamespace;
    execute replace(def, '30 days', '180 days');
  end loop;
end $$;

select cron.unschedule('budget-history-cleanup');
select cron.schedule(
  'budget-history-cleanup',
  '17 2 * * *',
  $$delete from public.budget_history where saved_at < now() - interval '180 days'$$
);
