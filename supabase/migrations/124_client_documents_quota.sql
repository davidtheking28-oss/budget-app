create or replace function public.client_documents_quota() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.client_documents where client_id = new.client_id) >= 150 then
    raise exception 'document limit reached' using errcode = '54000';
  end if;
  return new;
end $$;
revoke execute on function public.client_documents_quota() from public, anon, authenticated;

create trigger client_documents_quota before insert on public.client_documents
for each row execute function public.client_documents_quota();
