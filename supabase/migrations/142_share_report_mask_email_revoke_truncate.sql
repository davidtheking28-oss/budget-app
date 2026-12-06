-- The public report link showed the client's full email to anyone holding the link.
-- It now returns a masked address (first letter + domain); the report header only uses
-- it for display and initials. TRUNCATE was also granted to browser roles on two tables.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.get_shared_report(uuid)'::regprocedure);
  d := replace(d, $q$    'client_email', v_client_email,$q$,
    $q$    'client_email', case when v_client_email like '%@%' then left(v_client_email, 1) || '***@' || split_part(v_client_email, '@', 2) else v_client_email end,$q$);
  execute d;
end $$;

revoke truncate on public.merchant_votes from anon, authenticated;
revoke truncate on public.advisor_invites from anon, authenticated;
