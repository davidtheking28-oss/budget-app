create or replace function public.households_members_via_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.member_id is not null or new.member_email is not null then
        raise exception 'members join with an invite code' using errcode = '42501';
      end if;
    elsif (new.member_id is not null and new.member_id is distinct from old.member_id)
       or (new.member_email is not null and new.member_email is distinct from old.member_email) then
      raise exception 'members join with an invite code' using errcode = '42501';
    end if;
    if auth.uid() = new.owner_id then
      new.owner_email := coalesce(auth.jwt() ->> 'email', new.owner_email);
    end if;
  end if;
  return new;
end $$;

create trigger households_members_via_code before insert or update on public.households
for each row execute function public.households_members_via_code();

create or replace function public.stamp_created_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.created_at := now();
  return new;
end $$;

create trigger a_stamp_created_at before insert on public.ai_requests for each row execute function public.stamp_created_at();
create trigger a_stamp_created_at before insert on public.client_errors for each row execute function public.stamp_created_at();
create trigger a_stamp_created_at before insert on public.support_messages for each row execute function public.stamp_created_at();
revoke update on public.ai_requests from authenticated, anon;

create or replace function public.enforce_user_ai_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.ai_requests where user_id = new.user_id and created_at > now() - interval '24 hours') >= 300 then
    raise exception 'daily AI capacity reached' using errcode = '53400';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_user_ai_cap() from public, anon, authenticated;

create trigger b_user_ai_cap before insert on public.ai_requests for each row execute function public.enforce_user_ai_cap();

create or replace function public.fill_client_profile_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb; ph text;
begin
  if new.client_id is not null and (new.status = 'active' or new.requested_by_client)
     and (coalesce(new.name, '') = '' or coalesce(new.phone, '') = '') then
    select raw_user_meta_data, phone into m, ph from auth.users where id = new.client_id;
    if coalesce(new.name, '') = '' then new.name := nullif(trim(coalesce(m->>'full_name', m->>'name', '')), ''); end if;
    if coalesce(new.phone, '') = '' then new.phone := nullif(trim(coalesce(ph, m->>'phone', '')), ''); end if;
  end if;
  return new;
end $$;

create or replace function public.budget_data_owner_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and auth.uid() is distinct from old.user_id then
    raise exception 'only the owner can delete a budget' using errcode = '42501';
  end if;
  return old;
end $$;

create trigger budget_data_owner_delete before delete on public.budget_data
for each row execute function public.budget_data_owner_delete();

alter policy "advisor manages own logo" on storage.objects
  using (bucket_id = 'advisor-logos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'advisor-logos' and (storage.foldername(name))[1] = (select auth.uid())::text and public.is_advisor());

select cron.alter_job(9, command := replace(command, 'body:=''{}''::jsonb', 'body:=''{}''::jsonb, timeout_milliseconds:=30000'))
from cron.job where jobid = 9 and command not like '%timeout_milliseconds%';
