select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_url_inventory" x where true) = 6019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."path" collate "C"), '')) from dpg_catalog."legacy_url_inventory" x where true) = '8ba50962a0cd236df505db1a0267c7ab') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_url_inventory" x where true) = 6019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."path" collate "C"), '')) from dpg_catalog."legacy_url_inventory" x where true) = '8ba50962a0cd236df505db1a0267c7ab') end as ok
