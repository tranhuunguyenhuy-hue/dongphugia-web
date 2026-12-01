-- #597 R-B1 postcheck (read-only, one row `ok`): the reader's dpg_commerce rights are EXACTLY schema USAGE + one SELECT per relation
-- and sequence + two default-ACL SELECT entries (tables, sequences), all granted by dpg_commerce_owner without grant option; no
-- column, function, CREATE, write, MAINTAIN, sequence USAGE/UPDATE or grant-option path; no membership; reader attributes as 001
-- (Production) or as the marked NOLOGIN stand-in (TEST/CI). Executed after the forward SQL in the same transaction and by
-- release-check afterwards (drift detection).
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
attr as (select (select n = 1 and production + nonprod = 1 from tc) as one_target, (select production = 1 from tc) as is_production),
racl as (select rel.oid, rel.relkind, a.* from rel cross join lateral aclexplode(rel.relacl) a where a.grantee = (select oid from rd))
select (select one_target from attr)
  and (select count(*) = 1 from rd)
  and case when (select is_production from attr) then
        coalesce((select rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                    and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
      else
        coalesce((select marker = 'dpg-backup-reader test stand-in (#597 R-B1); never on Production' and not rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole
                    and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                    and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
      end
  and (select count(*) = 0 from pg_auth_members m where m.member = (select oid from rd))
  -- schema: exactly one USAGE entry from the owner, no grant option, no CREATE
  and (select count(*) = 1 from nsp cross join lateral aclexplode(nsp.nspacl) a where a.grantee = (select oid from rd))
  and (select count(*) = 1 from nsp cross join lateral aclexplode(nsp.nspacl) a where a.grantee = (select oid from rd) and a.privilege_type = 'USAGE'
         and a.grantor = (select oid from own) and not a.is_grantable)
  and not has_schema_privilege((select oid from rd), 'dpg_commerce', 'CREATE')
  -- relations and sequences: exactly one SELECT entry each, from the owner, no grant option
  and (select count(*) = (select count(*) from rel) from racl)
  and (select count(*) = (select count(*) from rel) from racl where privilege_type = 'SELECT' and grantor = (select oid from own) and not is_grantable)
  and (select count(distinct oid) = (select count(*) from rel) from racl)
  and (select count(*) = 0 from pg_attribute att join rel on rel.oid = att.attrelid cross join lateral aclexplode(att.attacl) a where att.attacl is not null and a.grantee = (select oid from rd))
  and (select count(*) = 0 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = (select oid from nsp) and a.grantee = (select oid from rd))
  and (select count(*) = 0 from pg_proc p where p.pronamespace = (select oid from nsp) and p.prosecdef and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
         and has_function_privilege((select oid from rd), p.oid, 'EXECUTE'))
  -- default ACL: exactly SELECT on tables and on sequences of dpg_commerce_owner, nothing else
  and (select count(*) = 2 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclnamespace = (select oid from nsp) and a.grantee = (select oid from rd))
  and (select count(*) = 2 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclnamespace = (select oid from nsp) and a.grantee = (select oid from rd)
         and d.defaclrole = (select oid from own) and d.defaclobjtype in ('r','S') and a.privilege_type = 'SELECT' and not a.is_grantable)
  and (select count(distinct d.defaclobjtype) = 2 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclnamespace = (select oid from nsp) and a.grantee = (select oid from rd))
  -- no effective write / mutation / grant-option path on any dpg_commerce relation or sequence
  and (select count(*) = 0 from rel where case when rel.relkind = 'S'
          then has_sequence_privilege((select oid from rd), rel.oid, 'USAGE,UPDATE') or has_sequence_privilege((select oid from rd), rel.oid, 'SELECT WITH GRANT OPTION')
          else has_table_privilege((select oid from rd), rel.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_table_privilege((select oid from rd), rel.oid, 'SELECT WITH GRANT OPTION')
            or has_any_column_privilege((select oid from rd), rel.oid, 'INSERT,UPDATE,REFERENCES')
            or case when current_setting('server_version_num')::int >= 170000 then has_table_privilege((select oid from rd), rel.oid, 'MAINTAIN') else false end end)
  and not has_database_privilege((select oid from rd), current_database(), 'CREATE') as ok
