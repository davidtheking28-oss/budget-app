drop policy if exists "issuer advisor reads client agreements" on public.client_agreements;
create policy "issuer advisor reads client agreements" on public.client_agreements
  for select
  using (
    is_advisor() and advisor_mfa_ok()
    and exists (
      select 1 from public.agreement_versions v
      where v.version = client_agreements.version
        and v.issuer_user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.advisor_clients ac
      where ac.advisor_id = (select auth.uid())
        and ac.client_id = client_agreements.user_id
        and ac.status <> 'pending'
    )
  );
