-- #597 R-B1 precheck (read-only, one row `ok`). True only in the reviewed pre-grant state; it must also be true again after the
-- rollback. Production: the existing backup login (supabase/m5-production/001) with exactly its 001 attributes. TEST / CI: either
-- no reader at all (the forward SQL creates a NOLOGIN stand-in) or that marked stand-in. In both: the reader holds nothing in
-- dpg_commerce, dpg_commerce has exactly the reviewed 6 tables + 5 sequences, every object there belongs to the NOLOGIN owner
-- dpg_commerce_owner, and the operator can act as that owner (SET, or ADMIN for a temporary SET membership).
with tc as (
  select count(*) as n,
    count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-runtime' and to_jsonb(t)->>'region' = 'ap-southeast-1' and to_jsonb(t)->>'environment' = 'preview'
                       and to_jsonb(t)->>'hard_database_ceiling_bytes' = '367001600' and to_jsonb(t)->>'production_writes_allowed' = 'true') as production,
    count(*) filter (where to_jsonb(t)->>'project_name' in ('dongphugia-phase2-preview-290', 'dpg-release-ci')
                       and to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false') as nonprod
  from dpg_control.target_contract t),
own as (select oid from pg_roles where rolname = 'dpg_commerce_owner'),
rd as (select r.*, shobj_description(r.oid, 'pg_authid') as marker from pg_roles r where r.rolname = 'dpg_backup_reader'),
nsp as (select oid, nspowner, nspacl from pg_namespace where nspname = 'dpg_commerce'),
rel as (select c.oid, c.relname, c.relkind, c.relowner, c.relacl from pg_class c where c.relnamespace = (select oid from nsp) and c.relkind in ('r','p','v','m','S','f')),
attr as (select (select n = 1 and production + nonprod = 1 from tc) as one_target, (select production = 1 from tc) as is_production)
select (select one_target from attr)
  -- owner role and ownership
  and (select count(*) = 1 from own)
  and (select not rolcanlogin and not rolsuper and not rolbypassrls from pg_roles where oid = (select oid from own))
  and (select count(*) = 1 from nsp) and (select nspowner = (select oid from own) from nsp)
  and (select count(*) = 0 from rel where relowner <> (select oid from own))
  and (select count(*) = 0 from pg_proc p where p.pronamespace = (select oid from nsp) and p.proowner <> (select oid from own))
  and (select count(*) filter (where relkind = 'r') = 6 and count(*) filter (where relkind = 'S') = 5 and count(*) filter (where relkind not in ('r','S')) = 0 from rel)
  and (select count(*) = 6 from rel where relkind = 'r' and relname in ('orders','order_lines','quotes','quote_lines','events','rate_buckets'))
  -- operator can act as the owner
  and (pg_has_role(current_user, 'dpg_commerce_owner', 'SET') or pg_has_role(current_user, 'dpg_commerce_owner', 'MEMBER WITH ADMIN OPTION'))
  -- reader state
  and case when (select is_production from attr) then
        (select count(*) = 1 from rd)
        and coalesce((select rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                        and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
      else
        (select count(*) = 0 from rd)
        or coalesce((select marker = 'dpg-backup-reader test stand-in (#597 R-B1); never on Production' and not rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole
                        and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                        and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
      end
  and (select count(*) = 0 from pg_auth_members m where m.member = (select oid from rd))
  -- the reader holds nothing in dpg_commerce (schema, relation, column, function, default ACL; effective schema rights)
  and (select count(*) = 0 from nsp cross join lateral aclexplode(coalesce(nsp.nspacl, acldefault('n', nsp.nspowner))) a where a.grantee = (select oid from rd))
  and (select count(*) = 0 from rel cross join lateral aclexplode(rel.relacl) a where a.grantee = (select oid from rd))
  and (select count(*) = 0 from pg_attribute att join rel on rel.oid = att.attrelid cross join lateral aclexplode(att.attacl) a where att.attacl is not null and a.grantee = (select oid from rd))
  and (select count(*) = 0 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = (select oid from nsp) and a.grantee = (select oid from rd))
  and (select count(*) = 0 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclnamespace = (select oid from nsp) and a.grantee = (select oid from rd))
  and not coalesce(has_schema_privilege((select oid from rd), 'dpg_commerce', 'USAGE'), false)
  and not coalesce(has_schema_privilege((select oid from rd), 'dpg_commerce', 'CREATE'), false) as ok
