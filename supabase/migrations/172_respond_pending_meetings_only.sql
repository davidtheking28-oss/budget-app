create or replace function public.respond_client_meeting(p_id uuid, p_status text, p_decline_note text default null)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  if p_status is null or p_status not in ('confirmed', 'declined') then
    raise exception 'invalid response' using errcode = '22023';
  end if;
  update public.advisor_meetings m
  set status = p_status, decline_note = case when p_status = 'declined' then left(p_decline_note, 1000) else m.decline_note end
  where m.id = p_id and m.client_id = (select auth.uid()) and m.for_client
    and m.status = 'pending' and not coalesce(m.requested_by_client, false) and m.scheduled_at > now()
    and exists (select 1 from public.advisor_clients ac where ac.client_id = m.client_id and ac.advisor_id = m.advisor_id and ac.status = 'active');
  if not found then raise exception 'meeting unavailable' using errcode = '42501'; end if;
end $$;
