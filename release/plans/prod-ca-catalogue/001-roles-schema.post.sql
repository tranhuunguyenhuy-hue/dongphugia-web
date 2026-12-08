select exists (select 1 from pg_namespace where nspname = 'dpg_catalog')
  and (select count(*) = 3 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime') and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls and not rolreplication and not rolinherit)
  and pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'SET') and not pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'USAGE')
  and not exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname in ('dpg_catalog_ro', 'dpg_catalog_rw') and m.member = (select oid from pg_roles where rolname = 'dpg_public_catalogue')) as ok
