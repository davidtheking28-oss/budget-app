alter table public.client_documents add column removed_at timestamptz;

create function public.client_documents_keep_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' then
    return old;
  end if;
  update public.client_documents set removed_at = now() where id = old.id and removed_at is null;
  return null;
end $$;

revoke all on function public.client_documents_keep_removed() from public, anon, authenticated;

create trigger client_documents_keep_removed before delete on public.client_documents
for each row execute function public.client_documents_keep_removed();

drop policy "client reads own documents" on public.client_documents;
create policy "client reads own documents" on public.client_documents for select
  using ((select auth.uid()) = client_id and removed_at is null);

drop policy "client adds own documents" on public.client_documents;
create policy "client adds own documents" on public.client_documents for insert
  with check ((select auth.uid()) = client_id and path like (select auth.uid())::text || '/%' and removed_at is null);

create function public.client_document_recorded(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.client_documents where client_id = auth.uid() and path = p_path);
$$;

revoke all on function public.client_document_recorded(text) from public, anon;
grant execute on function public.client_document_recorded(text) to authenticated;

drop policy "client manages own document files" on storage.objects;
create policy "client reads own document files" on storage.objects for select
  using (bucket_id = 'client-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "client adds own document files" on storage.objects for insert
  with check (bucket_id = 'client-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "client deletes unrecorded document files" on storage.objects for delete
  using (bucket_id = 'client-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and not public.client_document_recorded(name));

create or replace function public.client_documents_quota() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.client_documents where client_id = new.client_id and removed_at is null) >= 150
     or (select count(*) from public.client_documents where client_id = new.client_id) >= 450 then
    raise exception 'document limit reached' using errcode = '54000';
  end if;
  return new;
end $$;
