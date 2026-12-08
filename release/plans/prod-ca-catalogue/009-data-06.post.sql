select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 4184
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 'ecce8d57666f9ef03f8e86501f24eed4'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 3866
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 'b86a811cd71e1efd4f62165f72f73514'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 4201
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = '409fd775e4971e8b483f5912e8d69282') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 4184
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 'ecce8d57666f9ef03f8e86501f24eed4'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 3866
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 'b86a811cd71e1efd4f62165f72f73514'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 4201
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = '409fd775e4971e8b483f5912e8d69282') end as ok
