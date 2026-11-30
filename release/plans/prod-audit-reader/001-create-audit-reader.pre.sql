with approved(nspname, relname) as (values ('dpg_control','target_contract'), ('dpg_app','brands'), ('dpg_app','categories'), ('dpg_app','products'),
  ('dpg_app','product_source_mappings'), ('dpg_app','order_items'), ('dpg_app','quote_items'), ('dpg_commerce','order_lines'), ('dpg_commerce','quote_lines')),
rel as (select a.nspname, a.relname, c.relowner from approved a join pg_namespace n on n.nspname = a.nspname join pg_class c on c.relnamespace = n.oid and c.relname = a.relname and c.relkind in ('r','p')),
own as (select relowner as owner from rel union select n.nspowner from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control')),
tc as (select count(*) as n,
  count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-runtime' and to_jsonb(t)->>'region' = 'ap-southeast-1' and to_jsonb(t)->>'environment' = 'preview'
                     and to_jsonb(t)->>'hard_database_ceiling_bytes' = '367001600' and to_jsonb(t)->>'production_writes_allowed' = 'true') as production,
  count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-phase2-preview-290' and to_jsonb(t)->>'environment' = 'preview_synthetic'
                     and to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false') as test
  from dpg_control.target_contract t)
select (select n = 1 and production + test = 1 from tc)
  and not exists (select 1 from pg_roles r where r.rolname = 'dpg_audit_reader')
  and (select count(*) = 9 from rel)
  and (select r.rolcreaterole and r.rolbypassrls and not r.rolsuper from pg_roles r where r.rolname = current_user)
  and (select bool_and(pg_has_role(current_user, own.owner, 'SET') or pg_has_role(current_user, own.owner, 'MEMBER WITH ADMIN OPTION')) from own)
  and (select count(*) = 3 from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control')) as ok
