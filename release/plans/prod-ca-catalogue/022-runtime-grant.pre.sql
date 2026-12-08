select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (pg_has_role('dpg_public_m3_test', 'dpg_catalog_runtime_test', 'SET')
  and not pg_has_role('dpg_public_m3_test', 'dpg_catalog_runtime_test', 'USAGE')) else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select count(*) = 12 from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'v')
  and not pg_has_role('dpg_public_catalogue', 'dpg_catalog_runtime', 'MEMBER')) end as ok
