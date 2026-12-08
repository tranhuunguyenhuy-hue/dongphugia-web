select pg_has_role('dpg_public_catalogue', 'dpg_catalog_runtime', 'SET') and not pg_has_role('dpg_public_catalogue', 'dpg_catalog_runtime', 'USAGE')
  and exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname = 'dpg_catalog_runtime' and m.member = (select oid from pg_roles where rolname = 'dpg_public_catalogue') and m.set_option and not m.inherit_option and not m.admin_option)
  and not pg_has_role('dpg_public_catalogue', 'dpg_catalog_rw', 'MEMBER') and not pg_has_role('dpg_public_catalogue', 'dpg_catalog_ro', 'USAGE') as ok
