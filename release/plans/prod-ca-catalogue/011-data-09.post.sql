select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 4201
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = '409fd775e4971e8b483f5912e8d69282'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 4182
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 'c8c894f1c18c0c0ab5416bde2b206378' as ok
