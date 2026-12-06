alter table public.legal_acceptances
  add column subject_id uuid,
  add column email text,
  add column account_deleted_at timestamptz,
  alter column user_id drop not null;

update public.legal_acceptances l
  set subject_id = l.user_id, email = u.email
  from auth.users u where u.id = l.user_id;

alter table public.legal_acceptances drop constraint legal_acceptances_user_id_fkey;
alter table public.legal_acceptances
  add constraint legal_acceptances_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;

create or replace function public.legal_acceptances_mark_deleted() returns trigger
language plpgsql set search_path to '' as $$
begin
  if old.user_id is not null and new.user_id is null then
    new.account_deleted_at := now();
  end if;
  return new;
end; $$;

create trigger legal_acceptances_mark_deleted before update of user_id on public.legal_acceptances
  for each row execute function public.legal_acceptances_mark_deleted();

create or replace function public.accept_legal_documents(p_terms_version text, p_privacy_version text, p_age_18 boolean)
returns timestamptz language plpgsql security definer set search_path to '' as $$
declare receipt timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_age_18 is distinct from true then raise exception 'Age confirmation required' using errcode = '22023'; end if;
  if p_terms_version is distinct from '2026-10-12' or p_privacy_version is distinct from '2026-10-12' then
    raise exception 'Unsupported legal document version' using errcode = '22023';
  end if;
  insert into public.legal_acceptances(user_id, subject_id, email, terms_version, privacy_version, age_18_confirmed)
    values(auth.uid(), auth.uid(), (select email from auth.users where id = auth.uid()), p_terms_version, p_privacy_version, true)
    on conflict (user_id, terms_version, privacy_version) do nothing;
  select accepted_at into receipt from public.legal_acceptances
    where user_id = auth.uid() and terms_version = p_terms_version and privacy_version = p_privacy_version;
  return receipt;
end; $$;

select cron.schedule('legal-acceptances-cleanup', '55 3 * * *',
  $$delete from public.legal_acceptances where account_deleted_at < now() - interval '7 years'$$);
