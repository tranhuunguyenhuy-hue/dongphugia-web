select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 4184
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 'ecce8d57666f9ef03f8e86501f24eed4'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 3866
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 'b86a811cd71e1efd4f62165f72f73514'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 4201
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = '409fd775e4971e8b483f5912e8d69282') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 5070848 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.media'::regclass)
  and (select count(*) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 0) end as ok
