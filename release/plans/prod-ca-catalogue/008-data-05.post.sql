select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_link" x where true) = 6539
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id", x."legacy_product_id"), '')) from dpg_catalog."legacy_link" x where true) = 'f1d13f126cd3936458b5d4ac5fff44c2'
  and (select count(*) from dpg_catalog."exception" x where true) = 67
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."exception" x where true) = '7b54b60ac659632b1f0b0eba3146c993'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (1) and ("id") <= (4138)) = 4138
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (1) and ("id") <= (4138)) = '072758163981310f9a4aa8dba818e657'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (4139) and ("id") <= (8323)) = 4185
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (4139) and ("id") <= (8323)) = '29d19f2407eaaf4e0b1cfb5474c9d09b') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_link" x where true) = 6539
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id", x."legacy_product_id"), '')) from dpg_catalog."legacy_link" x where true) = 'f1d13f126cd3936458b5d4ac5fff44c2'
  and (select count(*) from dpg_catalog."exception" x where true) = 67
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."exception" x where true) = '7b54b60ac659632b1f0b0eba3146c993'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (1) and ("id") <= (4138)) = 4138
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (1) and ("id") <= (4138)) = '072758163981310f9a4aa8dba818e657'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (4139) and ("id") <= (8323)) = 4185
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (4139) and ("id") <= (8323)) = '29d19f2407eaaf4e0b1cfb5474c9d09b') end as ok
