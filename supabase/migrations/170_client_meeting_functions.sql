create or replace function public.client_meetings()
returns table(id uuid, advisor_id uuid, scheduled_at timestamptz, notes text, status text, requested_by_client boolean)
language sql stable security definer set search_path to ''
as $$
  select m.id, m.advisor_id, m.scheduled_at, m.notes, m.status, m.requested_by_client
  from public.advisor_meetings m
  where m.client_id = (select auth.uid()) and m.for_client
    and exists (select 1 from public.advisor_clients ac where ac.client_id = m.client_id and ac.advisor_id = m.advisor_id and ac.status = 'active')
  order by m.scheduled_at;
$$;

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
    and exists (select 1 from public.advisor_clients ac where ac.client_id = m.client_id and ac.advisor_id = m.advisor_id and ac.status = 'active');
  if not found then raise exception 'meeting unavailable' using errcode = '42501'; end if;
end $$;

revoke execute on function public.client_meetings() from public, anon;
revoke execute on function public.respond_client_meeting(uuid, text, text) from public, anon;
grant execute on function public.client_meetings() to authenticated;
grant execute on function public.respond_client_meeting(uuid, text, text) to authenticated;

do $$
declare def text := pg_get_functiondef('public.request_client_meeting(uuid,timestamptz,text,uuid)'::regprocedure);
begin
  if (length(def) - length(replace(def, 'return to_jsonb(meeting);', ''))) / length('return to_jsonb(meeting);') <> 2 then
    raise exception 'unexpected request_client_meeting body';
  end if;
  execute replace(def, 'return to_jsonb(meeting);', 'return to_jsonb(meeting) - ''summary'' - ''decisions'';');
end $$;
