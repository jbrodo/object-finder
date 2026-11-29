-- The complex model is optional JSON on the building, written with the building's own policies.
begin;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000005a1', 'owner-site@example.com'),
 ('00000000-0000-0000-0000-0000000005a2', 'viewer-site@example.com');
insert into public.projects(id, name, owner_id) values
 ('00000000-0000-0000-0000-0000000005f1', 'Complesso', '00000000-0000-0000-0000-0000000005a1');
insert into public.project_members(project_id, user_id, role) values
 ('00000000-0000-0000-0000-0000000005f1', '00000000-0000-0000-0000-0000000005a2', 'viewer');
insert into public.buildings(id, project_id, name) values
 ('00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000005f1', 'Via Esempio 1');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000005a1', true);
update public.buildings set site_model = '{"version":1,"blocks":[{"id":"a","floors":4,"footprint":[[0,0],[10,0],[10,10]]}]}'
 where id = '00000000-0000-0000-0000-0000000005b1';
do $$ begin
  if (select site_model->>'version' from public.buildings where id = '00000000-0000-0000-0000-0000000005b1') is distinct from '1' then
    raise exception 'owner could not save the model'; end if;
  begin
    update public.buildings set site_model = '[1,2]' where id = '00000000-0000-0000-0000-0000000005b1';
    raise exception 'non-object model accepted';
  exception when check_violation then null; end;
  begin
    update public.buildings set site_model = jsonb_build_object('version', 1, 'pad', repeat('x', 70000))
     where id = '00000000-0000-0000-0000-0000000005b1';
    raise exception 'oversized model accepted';
  exception when check_violation then null; end;
end $$;

-- A viewer reads the model but cannot change it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000005a2', true);
do $$ declare changed int; begin
  if (select site_model from public.buildings where id = '00000000-0000-0000-0000-0000000005b1') is null then
    raise exception 'viewer cannot read the model'; end if;
  update public.buildings set site_model = null where id = '00000000-0000-0000-0000-0000000005b1';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'viewer changed the model'; end if;
end $$;
rollback;
