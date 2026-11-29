-- Private original documents, linked to one draft import. Object names never contain filenames.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('water-documents', 'water-documents', false, 6291456,
    array['image/jpeg', 'image/png', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.water_import_documents (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null,
    building_id uuid not null,
    import_id uuid not null,
    storage_path text not null unique,
    filename text not null check (char_length(btrim(filename)) between 1 and 255),
    media_type text not null check (media_type in ('image/jpeg', 'image/png', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
    created_by uuid not null default auth.uid() references auth.users(id),
    created_at timestamptz not null default now(),
    foreign key (import_id, project_id, building_id) references public.water_imports(id, project_id, building_id),
    check (storage_path = project_id::text || '/' || import_id::text || '/' || id::text)
);
create index water_import_documents_import_idx on public.water_import_documents(import_id);
alter table public.water_import_documents enable row level security;
create policy water_documents_read on public.water_import_documents for select to authenticated
using (public.has_feature_permission(project_id, 'water', 'view') and public.has_feature_permission(project_id, 'water', 'import'));
create policy water_documents_insert on public.water_import_documents for insert to authenticated
with check (created_by = (select auth.uid()) and public.has_feature_permission(project_id, 'water', 'view')
    and public.has_feature_permission(project_id, 'water', 'import') and exists (
        select 1 from public.water_imports i where i.id = water_import_documents.import_id and i.project_id = water_import_documents.project_id
          and i.created_by = (select auth.uid()) and i.confirmed_at is null));
create policy water_documents_delete on public.water_import_documents for delete to authenticated
using (created_by = (select auth.uid()) and public.has_feature_permission(project_id, 'water', 'view')
    and public.has_feature_permission(project_id, 'water', 'import') and exists (
        select 1 from public.water_imports i where i.id = water_import_documents.import_id and i.project_id = water_import_documents.project_id
          and i.created_by = (select auth.uid()) and i.confirmed_at is null));
grant select, insert, delete on public.water_import_documents to authenticated;

create policy water_document_storage_read on storage.objects for select to authenticated
using (bucket_id = 'water-documents' and exists (
    select 1 from public.water_import_documents d where d.storage_path = storage.objects.name));
create policy water_document_storage_insert on storage.objects for insert to authenticated
with check (bucket_id = 'water-documents' and exists (
    select 1 from public.water_import_documents d join public.water_imports i on i.id = d.import_id
    where d.storage_path = storage.objects.name and d.created_by = (select auth.uid())
      and i.created_by = (select auth.uid()) and i.confirmed_at is null));
create policy water_document_storage_delete on storage.objects for delete to authenticated
using (bucket_id = 'water-documents' and exists (
    select 1 from public.water_import_documents d join public.water_imports i on i.id = d.import_id
    where d.storage_path = storage.objects.name and d.created_by = (select auth.uid())
      and i.created_by = (select auth.uid()) and i.confirmed_at is null));
