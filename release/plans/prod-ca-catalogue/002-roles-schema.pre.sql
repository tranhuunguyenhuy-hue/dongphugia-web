select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (exists (select 1 from pg_namespace where nspname = 'dpg_catalog')
  and (select count(*) = 3 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime_test'))) else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and not exists (select 1 from pg_namespace where nspname = 'dpg_catalog')
  and not exists (select 1 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime'))
  and exists (select 1 from pg_roles where rolname = 'dpg_public_catalogue' and rolcanlogin and not rolsuper and not rolcreaterole and not rolbypassrls and not rolinherit)
  and (select rolcreaterole or rolsuper from pg_roles where rolname = current_user)
  and not exists (select 1 from pg_default_acl d where d.defaclnamespace = 0 and d.defaclrole = (select oid from pg_roles where rolname = current_user))
  and (select pg_database_size(current_database()) + 60760064 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)) end as ok
