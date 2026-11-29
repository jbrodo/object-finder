-- Model of a building complex for the web app (web/site-model.js): footprints, floors, paths and
-- the underground garage, as JSON. Optional; read and written with the building's own policies.
alter table public.buildings add column site_model jsonb
    check (site_model is null or (jsonb_typeof(site_model) = 'object' and pg_column_size(site_model) <= 65536));
comment on column public.buildings.site_model is 'Isometric model of the complex (version 1), see web/site-model.js';
