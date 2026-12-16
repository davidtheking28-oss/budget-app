select cron.schedule(
  'purge-removed-documents',
  '53 2 * * *',
  replace(command, '/functions/v1/budget-push', '/functions/v1/purge-documents')
)
from cron.job
where command like '%/functions/v1/budget-push%'
order by jobid
limit 1;
