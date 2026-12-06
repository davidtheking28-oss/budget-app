-- The advisor's private CRM fields (background, tags, is_vip) live on advisor_clients,
-- whose SELECT policy also lets the client read their own link row. This view is the
-- advisor-only way to read them; migration 140 then hides the columns from clients.
create or replace view public.advisor_client_notes
with (security_invoker = false) as
select id, background, tags, is_vip
from public.advisor_clients
where advisor_id = (select auth.uid())
  and public.is_advisor()
  and public.advisor_mfa_ok();

revoke all on public.advisor_client_notes from public, anon;
grant select on public.advisor_client_notes to authenticated;
