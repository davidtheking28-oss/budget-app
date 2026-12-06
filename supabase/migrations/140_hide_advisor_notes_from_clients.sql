-- Clients can read their own advisor_clients row; keep the advisor's private notes out
-- of it. Apply only after the apps read these fields through advisor_client_notes.
-- Any column added to advisor_clients later needs its own grant select to authenticated.
revoke select on public.advisor_clients from authenticated;
grant select (id, advisor_id, client_id, client_email, invite_code, status, created_at, expires_at, invited_email, phone, name, requested_by_client)
  on public.advisor_clients to authenticated;

alter publication supabase_realtime drop table public.advisor_clients;
alter publication supabase_realtime add table public.advisor_clients
  (id, advisor_id, client_id, client_email, invite_code, status, created_at, expires_at, invited_email, phone, name, requested_by_client);
