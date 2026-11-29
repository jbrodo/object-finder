begin;
do $$ begin
  if not exists (select 1 from storage.buckets where id='water-documents' and public=false and file_size_limit=6291456) then
    raise exception 'water bucket must be private and size-limited'; end if;
end $$;
insert into auth.users(id,email) values
 ('12000000-0000-0000-0000-000000000001','docs-owner@example.com'),
 ('12000000-0000-0000-0000-000000000002','docs-viewer@example.com');
insert into public.projects(id,name,owner_id) values ('22000000-0000-0000-0000-000000000001','Casa','12000000-0000-0000-0000-000000000001');
insert into public.project_members(project_id,user_id,role) values ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','viewer');
insert into public.project_features values ('22000000-0000-0000-0000-000000000001','water',true);
insert into public.project_feature_grants(project_id,user_id,feature,permission) values
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001','water','view'),
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001','water','import'),
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','water','view');
insert into public.buildings(id,project_id,name) values ('33000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','Casa');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
insert into public.water_imports(id,project_id,building_id,source_name,source_type) values ('55000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000001','foto','photo');
insert into public.water_import_documents(id,project_id,building_id,import_id,storage_path,filename,media_type) values
 ('77000000-0000-0000-0000-000000000001','22000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',
 '22000000-0000-0000-0000-000000000001/55000000-0000-0000-0000-000000000001/77000000-0000-0000-0000-000000000001','foto.png','image/png');
insert into storage.objects(bucket_id,name) values ('water-documents','22000000-0000-0000-0000-000000000001/55000000-0000-0000-0000-000000000001/77000000-0000-0000-0000-000000000001');
do $$ begin
  if (select count(*) from storage.objects where bucket_id='water-documents') <> 1 then raise exception 'owner cannot read'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('water-documents','unregistered');
    raise exception 'unregistered file allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='water-documents') or exists(select 1 from public.water_import_documents) then
    raise exception 'non-importer saw document'; end if;
end $$;
reset role;
update public.water_imports set confirmed_at=now(), confirmed_by='12000000-0000-0000-0000-000000000001'
where id='55000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
do $$ begin
  begin
    insert into public.water_import_documents(id,project_id,building_id,import_id,storage_path,filename,media_type) values
      ('77000000-0000-0000-0000-000000000002','22000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000001','55000000-0000-0000-0000-000000000001',
       '22000000-0000-0000-0000-000000000001/55000000-0000-0000-0000-000000000001/77000000-0000-0000-0000-000000000002','foto.png','image/png');
    raise exception 'confirmed import accepts new document';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.project_features set enabled=false where feature='water' and project_id='22000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
do $$ begin if exists(select 1 from storage.objects where bucket_id='water-documents') then raise exception 'disabled access'; end if; end $$;
rollback;
