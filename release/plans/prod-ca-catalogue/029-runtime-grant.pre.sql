select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select count(*) = 12 from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'v')
  and not pg_has_role('dpg_public_catalogue', 'dpg_catalog_runtime', 'MEMBER') as ok
