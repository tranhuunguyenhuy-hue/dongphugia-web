select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and not exists (select 1 from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'v')
  and not exists (select 1 from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) as ok
