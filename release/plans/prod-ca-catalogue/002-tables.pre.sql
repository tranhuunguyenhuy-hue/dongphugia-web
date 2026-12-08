select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and exists (select 1 from pg_namespace where nspname = 'dpg_catalog')
  and not exists (select 1 from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace) as ok
