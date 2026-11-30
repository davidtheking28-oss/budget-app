select cron.schedule(
  'budget-history-cleanup',
  '17 2 * * *',
  $$delete from public.budget_history where saved_at < now() - interval '30 days'$$
);
