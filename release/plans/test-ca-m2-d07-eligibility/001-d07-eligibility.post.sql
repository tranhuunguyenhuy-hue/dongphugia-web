-- Foundation R3 step 1 postcheck: every accepted predicate of the previous step (25 tables, 0 routines, RLS, roles, grants, unique option code, security-barrier public views with the delivery-aware image columns) and 37 = sku_readiness relaxed (specs/dimensions and essentials are no longer part of data_ready), same 22 columns, same owner, same grants.
with
fp as (
  select 'schemas' as component, count(*)::int as item_count,
    md5(coalesce(string_agg(n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || coalesce(n.nspacl::text, ''), '|' order by n.nspname), '')) as digest
  from pg_namespace n where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  union all
  select 'relations', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(c.reloptions::text, ''), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
  union all
  select 'columns', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || coalesce(a.attacl::text, ''), '|' order by n.nspname, c.relname, a.attnum), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('r', 'v', 'm', 'p', 'f') and a.attnum > 0 and not a.attisdropped
  union all
  select 'view_definitions', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || md5(pg_get_viewdef(c.oid)), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('v', 'm')
  union all
  select 'constraints_indexes_triggers', count(*)::int,
    md5(coalesce(string_agg(x.k, '|' order by x.k), ''))
  from (
    select 'con:' || n.nspname || '.' || c.relname || ':' || k.conname || ':' || pg_get_constraintdef(k.oid) as k from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
    union all select 'idx:' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
    union all select 'trg:' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  ) x
  union all
  select 'routines', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_userbyid(p.proowner) || ':' || p.prokind::text || ':' || p.prosecdef::text || ':' || coalesce(p.proacl::text, '') || ':' || coalesce(p.proconfig::text, '') || ':' || md5(coalesce(p.prosrc, '')), '|' order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), ''))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  union all
  select 'policies', count(*)::int,
    md5(coalesce(string_agg(pol.polrelid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polrelid::regclass::text, pol.polname), ''))
  from pg_policy pol where coalesce((select c.relnamespace <> to_regnamespace('dpg_catalog') from pg_class c where c.oid = pol.polrelid), true)
  union all
  select 'roles', count(*)::int,
    md5(coalesce(string_agg(r.rolname || ':' || r.rolsuper::text || r.rolinherit::text || r.rolcreaterole::text || r.rolcreatedb::text || r.rolcanlogin::text || r.rolreplication::text || r.rolbypassrls::text || ':' || r.rolconnlimit::text || ':' || coalesce(r.rolconfig::text, ''), '|' order by r.rolname), ''))
  from pg_roles r where r.rolname !~ '^dpg_catalog_'
  union all
  select 'memberships', count(*)::int,
    md5(coalesce(string_agg(pg_get_userbyid(m.roleid) || '>' || pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text, '|' order by pg_get_userbyid(m.roleid), pg_get_userbyid(m.member)), ''))
  from pg_auth_members m where pg_get_userbyid(m.roleid) !~ '^dpg_catalog_' and pg_get_userbyid(m.member) !~ '^dpg_catalog_'
  union all
  select 'default_acl', count(*)::int,
    md5(coalesce(string_agg(pg_get_userbyid(d.defaclrole) || ':' || d.defaclnamespace::text || ':' || d.defaclobjtype::text || ':' || d.defaclacl::text, '|' order by pg_get_userbyid(d.defaclrole), d.defaclnamespace, d.defaclobjtype), ''))
  from pg_default_acl d
  union all
  select 'extensions_event_triggers', count(*)::int,
    md5(coalesce(string_agg(x.k, '|' order by x.k), ''))
  from (select 'ext:' || e.extname || ':' || e.extversion as k from pg_extension e
        union all select 'evt:' || t.evtname || ':' || t.evtevent || ':' || t.evtenabled::text || ':' || coalesce(t.evttags::text, '') || ':' || t.evtfoid::regproc::text || ':' || md5(coalesce((select p.prosrc from pg_proc p where p.oid = t.evtfoid), '')) from pg_event_trigger t) x
  union all
  select 'database_acl', count(*)::int,
    md5(coalesce(string_agg(coalesce(d.datacl::text, '') || ':' || pg_get_userbyid(d.datdba), '|'), ''))
  from pg_database d where d.datname = current_database()
  union all
  select 'target_contract', count(*)::int,
    md5(coalesce(string_agg(t::text, '|' order by t::text), ''))
  from dpg_control.target_contract t

),
c(n, ok) as (values
  (1, (exists (select 1 from pg_namespace n where n.nspname = 'dpg_catalog' and n.nspowner = (select r.oid from pg_roles r where r.rolname = current_user)))),
  (2, ((select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r' and c.relname in ('brand', 'source_document', 'product', 'sku', 'code', 'code_conflict', 'legacy_link', 'price', 'media', 'exception', 'import_batch', 'change_log', 'eligibility_exception', 'import_stage', 'attribute_def', 'attribute_applicability', 'attribute_value', 'content', 'series', 'product_series', 'relation', 'voucher', 'patch', 'patch_row', 'price_version') and c.relowner = (select r.oid from pg_roles r where r.rolname = current_user))
       and (select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r'))),
  (3, ((select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r' and c.relrowsecurity)
       and (select count(*) = 25 from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relnamespace = to_regnamespace('dpg_catalog') and pol.polname = 'rw_all' and pol.polcmd = '*' and pol.polpermissive and pol.polroles = array[(select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw')]::oid[])
       and (select count(*) = 25 from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relnamespace = to_regnamespace('dpg_catalog')))),
  (4, (not exists (select 1 from pg_proc p where p.pronamespace = to_regnamespace('dpg_catalog')))),
  (5, ((select count(*) = 2 from pg_roles r where r.rolname in ('dpg_catalog_rw', 'dpg_catalog_ro') and not r.rolcanlogin and not r.rolsuper and not r.rolcreatedb and not r.rolcreaterole and not r.rolreplication and not r.rolbypassrls and not r.rolinherit and r.rolconfig is null))),
  (6, (not exists (select 1 from pg_auth_members m where pg_get_userbyid(m.member) like 'dpg\_catalog\_%'))),
  (7, (not exists (select 1 from pg_auth_members m where pg_get_userbyid(m.roleid) like 'dpg\_catalog\_%' and m.member <> (select r.oid from pg_roles r where r.rolname = current_user)))),
  (8, (not exists (select 1 from pg_shdepend s where s.refclassid = 'pg_authid'::regclass and s.deptype = 'o' and s.refobjid in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%')))),
  (9, ((select count(*) = 4 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'dpg_catalog'))),
  (10, (not exists (select 1 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'dpg_catalog' and (a.is_grantable or a.grantee = 0 or a.grantee not in (select (select r.oid from pg_roles r where r.rolname = current_user) union all select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%') or (a.grantee <> (select r.oid from pg_roles r where r.rolname = current_user) and a.privilege_type <> 'USAGE'))))),
  (11, ((select count(*) = 2 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'dpg_catalog' and a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%') and a.privilege_type = 'USAGE'))),
  (12, (not exists (select 1 from (
        select 'table' as obj, a.grantee, a.privilege_type, a.is_grantable from pg_class c, aclexplode(c.relacl) a where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r'
        union all select 'sequence', a.grantee, a.privilege_type, a.is_grantable from pg_class c, aclexplode(c.relacl) a where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'S') x
      where x.is_grantable or not (x.grantee = (select r.oid from pg_roles r where r.rolname = current_user)
        or (x.grantee = (select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw') and ((x.obj = 'table' and x.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')) or (x.obj = 'sequence' and x.privilege_type in ('USAGE', 'SELECT', 'UPDATE')))))))),
  (13, (not exists (select 1 from pg_class c, aclexplode(c.relacl) a where c.relnamespace <> to_regnamespace('dpg_catalog') and a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%')))),
  (14, (not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%')))),
  (15, (not exists (select 1 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname <> 'dpg_catalog' and a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%')))),
  (16, (not exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a where a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_catalog\_%')))),
  (17, (not exists (select 1 from pg_roles r where r.rolname !~ '^(pg_|dpg_catalog_)' and not r.rolsuper and r.oid <> (select r2.oid from pg_roles r2 where r2.rolname = current_user)
    and (has_schema_privilege(r.oid, to_regnamespace('dpg_catalog')::oid, 'CREATE')
      or exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))
      or exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind in ('r', 'v', 'm', 'p', 'f') and has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES'))
      or pg_has_role(r.oid, (select r2.oid from pg_roles r2 where r2.rolname = current_user), 'SET')
      or exists (select 1 from pg_roles pr where pr.rolname like 'dpg\_catalog\_%' and pg_has_role(r.oid, pr.oid, 'SET'))
      or ((has_schema_privilege(r.oid, to_regnamespace('dpg_catalog')::oid, 'USAGE')
           or exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and has_table_privilege(r.oid, c.oid, 'SELECT'))
           or exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind in ('r', 'v', 'm', 'p', 'f') and has_any_column_privilege(r.oid, c.oid, 'SELECT')))
          and not (r.rolname in ('supabase_etl_admin', 'supabase_read_only_user') and pg_has_role(r.oid, 'pg_read_all_data', 'USAGE'))))))),
  (18, (not exists (select 1 from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace where r.rolname like 'dpg\_catalog\_%' and c.relkind in ('r', 'v', 'm', 'p', 'f', 'S') and n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
    and has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') and (n.nspname like 'dpg\_%' or n.nspname = 'public')))),
  (19, (not exists (select 1 from pg_roles r, pg_namespace n where r.rolname like 'dpg\_catalog\_%' and n.nspname like 'dpg\_%' and n.nspname <> 'dpg_catalog' and has_schema_privilege(r.oid, n.oid, 'USAGE,CREATE')))),
  (20, (obj_description(to_regnamespace('dpg_catalog'), 'pg_namespace') = 'baseline ' || (select string_agg(f.component || ':' || f.item_count::text || ':' || f.digest, ';' order by f.component) from fp f))),
  (21, (not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = to_regnamespace('dpg_catalog') and a.attnum > 0 and a.attacl is not null))),
  (22, (not exists (select 1 from pg_roles r where r.rolname in ('supabase_etl_admin', 'supabase_read_only_user') and (r.rolsuper or r.rolcreaterole or r.rolcreatedb)))),
  (23, (not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind in ('r', 'S') and has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_ro'), c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
       and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r' and has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw'), c.oid, 'TRUNCATE,REFERENCES,TRIGGER')))),
  (24, (case when to_regclass('dpg_catalog.brand') is null then false
       else (xpath('/row/n/text()', query_to_xml('select count(*) as n from dpg_catalog.brand where code in (''TOTO'', ''INAX'')', false, true, '')))[1]::text::int = 2 end)),
  (25, (exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.sku') and pg_get_constraintdef(k.oid) ilike '%PARENT%')
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.code') and pg_get_constraintdef(k.oid) ilike '%PARENT%')
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.eligibility_exception') and pg_get_constraintdef(k.oid) ilike '%claims_manufacturer_verification%'))),
  (26, (pg_database_size(current_database()) <= (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1))),
  (30, (exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.import_stage') and pg_get_constraintdef(k.oid) ilike '%600000%'))),
  (31, (exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.attribute_value') and pg_get_constraintdef(k.oid) ilike '%sku_id IS NULL%product_id IS NULL%')
       and exists (select 1 from pg_indexes i where i.schemaname = 'dpg_catalog' and i.indexname in ('attribute_value_sku_uq', 'attribute_value_product_uq', 'relation_uq'))
       and (select count(*) = 3 from pg_indexes i where i.schemaname = 'dpg_catalog' and i.indexname in ('attribute_value_sku_uq', 'attribute_value_product_uq', 'relation_uq'))
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.content') and pg_get_constraintdef(k.oid) ilike '%approved%long_description IS NOT NULL%')
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.patch') and k.contype = 'u' and pg_get_constraintdef(k.oid) ilike '%manifest_sha256%')
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.voucher') and k.contype = 'u' and pg_get_constraintdef(k.oid) ilike '%sku_id%'))),
  (32, ((select count(*) = 12 from information_schema.columns c where c.table_schema = 'dpg_catalog' and c.table_name = 'media' and c.column_name in ('kind', 'hero_grade', 'derivative_of', 'sha256', 'width', 'height', 'bytes', 'has_alpha', 'aspect', 'storage_ref', 'verified', 'batch_id'))
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.media') and k.conname = 'media_hero_grade_kind'))),
  (33, (not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'S' and c.relowner <> (select r.oid from pg_roles r where r.rolname = current_user)))),
  (34, ((select count(*) = 2 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'v' and c.relname in ('attribute_required', 'attribute_effective') and c.relowner = (select r.oid from pg_roles r where r.rolname = current_user) and c.reloptions is null)
       and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'v' and c.relname in ('attribute_required', 'attribute_effective') and has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_ro'), c.oid, 'SELECT,INSERT,UPDATE,DELETE'))
       and (select count(*) = 2 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'v' and c.relname in ('attribute_required', 'attribute_effective') and has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw'), c.oid, 'SELECT') and not has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw'), c.oid, 'INSERT,UPDATE,DELETE')))),
  (35, ((to_regclass('dpg_catalog.price_version') is not null)
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.price_version') and k.contype = 'u' and pg_get_constraintdef(k.oid) ilike '%sku_id%source%observed_at%')
       and exists (select 1 from pg_constraint k where k.conrelid = to_regclass('dpg_catalog.price_version') and k.contype = 'c' and pg_get_constraintdef(k.oid) ilike '%outcome%'))),
  (36, ((to_regclass('dpg_catalog.sku_brand_market_code_uq') is not null)
       and exists (select 1 from pg_index i where i.indexrelid = to_regclass('dpg_catalog.sku_brand_market_code_uq') and i.indisunique and pg_get_indexdef(i.indexrelid) ilike '%(brand, market, mfr_code)%')
       and (select count(*) = 3 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'v' and c.relname in ('public_option', 'public_card', 'public_code_lookup') and coalesce(c.reloptions::text, '') ilike '%security_barrier=true%')
       and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT') and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_card', 'SELECT') and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_code_lookup', 'SELECT')
       and (select count(*) = 1 from information_schema.columns c where c.table_schema = 'dpg_catalog' and c.table_name = 'public_option' and c.column_name = 'image_state')
       and (select count(*) = 2 from information_schema.columns c where c.table_schema = 'dpg_catalog' and c.table_name = 'public_card' and c.column_name in ('image_state', 'image_sku_id'))
       and position('archive' in pg_get_viewdef('dpg_catalog.public_option'::regclass)) = 0)),
  (37, ((select count(*) = 1 from pg_class c where c.oid = to_regclass('dpg_catalog.sku_readiness') and c.relkind = 'v' and c.reloptions is null and c.relowner = (select r.oid from pg_roles r where r.rolname = current_user))
       and (select count(*) = 22 from information_schema.columns c where c.table_schema = 'dpg_catalog' and c.table_name = 'sku_readiness')
       and (select count(*) = 1 from (select 1 from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.specs', 'g')) x)
       and (select count(*) = 2 from (select 1 from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.essential_missing', 'g')) x)
       and (select count(*) = 1 from (select 1 from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.dimensions', 'g')) x)
       and has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_rw'), 'dpg_catalog.sku_readiness'::regclass, 'SELECT')
       and not has_table_privilege((select r.oid from pg_roles r where r.rolname = 'dpg_catalog_ro'), 'dpg_catalog.sku_readiness'::regclass, 'SELECT,INSERT,UPDATE,DELETE')
       and exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'v' and c.relname = 'sku_eligibility'))),
  (38, (position('attribute_value' in pg_get_viewdef('dpg_catalog.sku_eligibility'::regclass)) > 0
       and not exists (select 1 from dpg_catalog.public_option where image_state not in ('delivered','live_cdn') or image_url is null or not (priced or can_quote))))
)
select case
  when not exists (select 1 from c where ok is not true) then true
  when pg_current_xact_id_if_assigned() is not null and to_regnamespace('dpg_catalog') is not null
    then (select ('POSTCHECK_CONJUNCTS_FAILED:' || string_agg(n::text, ',' order by n))::int from c where ok is not true) > 0
  else false
end as ok
