with
fp as (
  select 'schemas' as component, count(*)::int as item_count,
    md5(coalesce(string_agg(n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || coalesce(n.nspacl::text, ''), '|' order by n.nspname), '')) as digest
  from pg_namespace n where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot'
  union all
  select 'relations', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(c.reloptions::text, ''), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot' and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
  union all
  select 'columns', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || coalesce(a.attacl::text, ''), '|' order by n.nspname, c.relname, a.attnum), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot' and c.relkind in ('r', 'v', 'm', 'p', 'f') and a.attnum > 0 and not a.attisdropped
  union all
  select 'view_definitions', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || md5(pg_get_viewdef(c.oid)), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot' and c.relkind in ('v', 'm')
  union all
  select 'constraints_indexes_triggers', count(*)::int,
    md5(coalesce(string_agg(x.k, '|' order by x.k), ''))
  from (
    select 'con:' || n.nspname || '.' || c.relname || ':' || k.conname || ':' || pg_get_constraintdef(k.oid) as k from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot'
    union all select 'idx:' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot'
    union all select 'trg:' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot'
  ) x
  union all
  select 'routines', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_userbyid(p.proowner) || ':' || p.prokind::text || ':' || p.prosecdef::text || ':' || coalesce(p.proacl::text, '') || ':' || coalesce(p.proconfig::text, '') || ':' || md5(coalesce(p.prosrc, '')), '|' order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), ''))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot'
  union all
  select 'policies', count(*)::int,
    md5(coalesce(string_agg(pol.polrelid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polrelid::regclass::text, pol.polname), ''))
  from pg_policy pol
  union all
  select 'roles', count(*)::int,
    md5(coalesce(string_agg(r.rolname || ':' || r.rolsuper::text || r.rolinherit::text || r.rolcreaterole::text || r.rolcreatedb::text || r.rolcanlogin::text || r.rolreplication::text || r.rolbypassrls::text || ':' || r.rolconnlimit::text || ':' || coalesce(r.rolconfig::text, ''), '|' order by r.rolname), ''))
  from pg_roles r where r.rolname !~ '^dpg_pilot_'
  union all
  select 'memberships', count(*)::int,
    md5(coalesce(string_agg(pg_get_userbyid(m.roleid) || '>' || pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text, '|' order by pg_get_userbyid(m.roleid), pg_get_userbyid(m.member)), ''))
  from pg_auth_members m where pg_get_userbyid(m.roleid) !~ '^dpg_pilot_' and pg_get_userbyid(m.member) !~ '^dpg_pilot_'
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

)

, rel as (select c.oid, c.relname, c.relkind, c.relacl from pg_class c where c.relnamespace = to_regnamespace('dpg_pilot') and c.relname like 'p\_%' and c.relkind in ('r', 'v')),
  fn as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prosrc from pg_proc p where p.pronamespace = to_regnamespace('dpg_pilot'))
select
  (select count(*) from rel where relkind = 'r') = 13 and (select count(*) from rel where relkind = 'v') = 3 and (select count(*) from fn) = 26
  and (select count(*) from pg_class c where c.relnamespace = to_regnamespace('dpg_pilot') and c.relkind not in ('r', 'v', 'i')) = 0
  and coalesce((case when to_regclass('dpg_pilot.pilot_object') is null then null else (xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_pilot.pilot_object where note = ''S3 test-pilot-slice''', false, true, '')))[1]::text::bigint end) = 42, false)
  and not exists (select 1 from rel where relacl is not null)
  and not exists (select 1 from pg_class c, aclexplode(c.relacl) a where c.relnamespace = to_regnamespace('dpg_pilot') and c.relname like 'p\_%')
  and not exists (select 1 from fn where proacl is null or proowner <> (select r.oid from pg_roles r where r.rolname = current_user) or proconfig is distinct from array['search_path=pg_catalog, pg_temp'])
  and not exists (select 1 from fn, aclexplode(fn.proacl) a where a.grantee = 0 or a.is_grantable or a.grantee not in (fn.proowner, (select r.oid from pg_roles r where r.rolname = 'dpg_pilot_ro'), (select r.oid from pg_roles r where r.rolname = 'dpg_pilot_rw')))
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_pilot_ro', oid, 'EXECUTE')) = array['p_cart_check','p_facet_counts','p_list_products','p_my_subjects','p_pdp','p_read_order','p_read_rfq','p_reconcile','p_request_digest','p_resolve_lines','p_search']::text[]
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_pilot_rw', oid, 'EXECUTE')) = array['p_accept_quote','p_cart_check','p_confirm_fees','p_facet_counts','p_issue_quote','p_list_products','p_my_subjects','p_new_principal','p_pdp','p_read_order','p_read_rfq','p_reconcile','p_request_digest','p_resolve_lines','p_revoke_grant','p_search','p_session','p_submit_order','p_submit_rfq','p_withdraw_quote']::text[]
  and (select count(*) from fn where prosecdef) = 21 and not exists (select 1 from fn where prosrc ~* '\mexecute\M' and proname not like 'p\_trg\_%')
  and not exists (select 1 from rel r where has_table_privilege('dpg_pilot_rw', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('dpg_pilot_ro', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  and (select count(*) = 2 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'dpg_pilot' and a.grantee in (select r.oid from pg_roles r where r.rolname like 'dpg\_pilot\_%') and a.privilege_type = 'USAGE')
  and not exists (select 1 from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace where r.rolname like 'dpg\_pilot\_%' and c.relkind in ('r', 'v', 'm', 'p', 'f', 'S') and n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_pilot' and has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') and (n.nspname like 'dpg\_%' or n.nspname = 'public'))
  and not exists (select 1 from pg_roles r, pg_namespace n where r.rolname like 'dpg\_pilot\_%' and n.nspname like 'dpg\_%' and n.nspname <> 'dpg_pilot' and has_schema_privilege(r.oid, n.oid, 'USAGE,CREATE'))
  and obj_description(to_regnamespace('dpg_pilot'), 'pg_namespace') = 'baseline ' || (select string_agg(f.component || ':' || f.item_count::text || ':' || f.digest, ';' order by f.component) from fp f) as ok
