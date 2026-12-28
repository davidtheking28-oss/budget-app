create or replace function public.log_expense_hook_event(p_stage text, p_detail jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  known boolean := exists (select 1 from public.expense_hooks h where left(h.token_hash, 8) = p_detail ->> 'tok');
begin
  if (select count(*) from public.expense_hook_events e
      where e.at > now() - interval '1 hour'
        and exists (select 1 from public.expense_hooks h where left(h.token_hash, 8) = e.detail ->> 'tok') = known)
     >= (case when known then 500 else 100 end) then return; end if;
  insert into public.expense_hook_events(stage, detail)
    values (left(coalesce(p_stage, ''), 40), case when length(coalesce(p_detail, '{}'::jsonb)::text) > 1000 then '{}'::jsonb else coalesce(p_detail, '{}'::jsonb) end);
  delete from public.expense_hook_events where at < now() - interval '7 days';
end;
$$;
