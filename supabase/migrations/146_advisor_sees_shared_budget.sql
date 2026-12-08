create policy "advisor of a household member reads the shared budget" on public.budget_data for select to authenticated
using (is_advisor() and advisor_mfa_ok() and exists (select 1 from public.households h join public.advisor_clients ac on ac.client_id = h.member_id where h.owner_id = budget_data.user_id and ac.advisor_id = (select auth.uid()) and ac.status = 'active'));

create policy "advisor of a household member updates the shared budget" on public.budget_data for update to authenticated
using (is_advisor() and advisor_mfa_ok() and exists (select 1 from public.households h join public.advisor_clients ac on ac.client_id = h.member_id where h.owner_id = budget_data.user_id and ac.advisor_id = (select auth.uid()) and ac.status = 'active'))
with check (is_advisor() and advisor_mfa_ok() and exists (select 1 from public.households h join public.advisor_clients ac on ac.client_id = h.member_id where h.owner_id = budget_data.user_id and ac.advisor_id = (select auth.uid()) and ac.status = 'active'));

create policy "advisor of a household member creates the shared budget" on public.budget_data for insert to authenticated
with check (is_advisor() and advisor_mfa_ok() and exists (select 1 from public.households h join public.advisor_clients ac on ac.client_id = h.member_id where h.owner_id = budget_data.user_id and ac.advisor_id = (select auth.uid()) and ac.status = 'active'));

do $$
declare
  d text := pg_get_functiondef('public.get_shared_report(uuid)'::regprocedure);
  old text := 'select * into v_row from public.budget_data where user_id = v_share.client_id;';
begin
  if position(old in d) = 0 then raise exception 'get_shared_report changed'; end if;
  execute replace(d, old, 'select * into v_row from public.budget_data where user_id = coalesce((select h.owner_id from public.households h where h.member_id = v_share.client_id limit 1), v_share.client_id);');
end $$;
