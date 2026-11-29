select (select count(*) = 1 from dpg_control.target_contract)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and not exists (select 1 from pg_namespace n where n.nspname like 'dpg\_pilot%')
  and not exists (select 1 from pg_roles r where r.rolname like 'dpg\_pilot%')
  and (select r.rolcreaterole or r.rolsuper from pg_roles r where r.rolname = current_user)
  and has_database_privilege(current_user, current_database(), 'CREATE')
  and pg_database_size(current_database()) + 2 * 1048576 + 15 * 1048576 <= least(350 * 1048576, (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1))
  and not exists (select 1 from pg_default_acl d where d.defaclnamespace = 0 and d.defaclrole = (select r.oid from pg_roles r where r.rolname = current_user))
  and not exists (select 1 from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where e.evtenabled <> 'D'
    and ((n.nspname = 'public' and p.proname = 'rls_auto_enable' and p.pronargs = 0 and p.prorettype = 'event_trigger'::regtype and p.prosecdef and p.proconfig = array['search_path=pg_catalog'] and md5(p.prosrc) = 'c44fb229ea8a6b0afd04a0a33261c16c') or (e.evtenabled = 'O' and n.nspname = 'extensions' and p.pronargs = 0 and p.prorettype = 'event_trigger'::regtype and p.prosecdef is false
      and p.prolang = (select l.oid from pg_language l where l.lanname = 'plpgsql') and p.proconfig = array['search_path=""']
      and (((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) in (
              ('issue_pg_cron_access', 'ddl_command_end', 'grant_pg_cron_access', '3a3917aad6ddd66182bf45b7490c3029'),
              ('issue_pg_graphql_access', 'ddl_command_end', 'grant_pg_graphql_access', 'dd3f3e2bb94cff45ef24b9cecb6af1c8'),
              ('issue_pg_net_access', 'ddl_command_end', 'grant_pg_net_access', '2ee4e6920eeba3068bcfa838105352e2'))
            and e.evttags = array['CREATE EXTENSION']::text[])
        or ((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) = ('issue_graphql_placeholder', 'sql_drop', 'set_graphql_placeholder', 'a2bc2d00b2cc2f5e8d2d6b8d73e2c360')
            and e.evttags = array['DROP EXTENSION']::text[])
        or ((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) in (
              ('pgrst_ddl_watch', 'ddl_command_end', 'pgrst_ddl_watch', '13ad6c2de901981ef320c4c3fd688d80'),
              ('pgrst_drop_watch', 'sql_drop', 'pgrst_drop_watch', 'af2fdf1fa2d2d85d3e56f51dfa61dbe4'))
            and e.evttags is null)))) is not true) as ok
