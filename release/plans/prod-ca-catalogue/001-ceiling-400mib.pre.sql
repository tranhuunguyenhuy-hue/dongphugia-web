select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then ((select count(*) = 1 from dpg_control.target_contract where hard_database_ceiling_bytes = 367001600)) else ((select count(*) = 1 from dpg_control.target_contract)
  and current_setting('TimeZone') = 'UTC'
  and (select count(*) = 1 from dpg_control.target_contract where singleton and hard_database_ceiling_bytes = 367001600)
  and exists (select 1 from pg_constraint where conrelid = 'dpg_control.target_contract'::regclass and conname = 'target_contract_hard_database_ceiling_bytes_check' and pg_get_constraintdef(oid) like '%= 367001600%')
  and (select md5(regexp_replace(rtrim(prosrc, E' \n'), ';$', '')) from pg_proc where oid = to_regprocedure('dpg_control.assert_free_tier_headroom(bigint)')) = '036d813d3741d4185f7891eecdc30842'
  and (select md5(regexp_replace(rtrim(prosrc, E' \n'), ';$', '')) from pg_proc where oid = to_regprocedure('dpg_control.enforce_free_tier_headroom()')) = '8d08ab1135adeea06f989b44f146d7f2'
  and (select md5(regexp_replace(rtrim(prosrc, E' \n'), ';$', '')) from pg_proc where oid = to_regprocedure('dpg_control.enforce_free_tier_headroom_statement()')) = '7e614162255fb8ce5b824805a11b9222'
  and pg_get_viewdef('dpg_control.free_tier_database_guard'::regclass) like '%(262144000)::bigint AS alert_250_mib_bytes%' and pg_get_viewdef('dpg_control.free_tier_database_guard'::regclass) like '%(314572800)::bigint AS alert_300_mib_bytes%' and pg_get_viewdef('dpg_control.free_tier_database_guard'::regclass) like '%(367001600)::bigint AS hard_stop_350_mib_bytes%'
  and pg_database_size(current_database()) < 367001600) end as ok
