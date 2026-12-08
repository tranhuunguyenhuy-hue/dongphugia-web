select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (1) and ("id") <= (5109)) = 5098
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."price_version" x where ("id") >= (1) and ("id") <= (5109)) = 'e0a4f0156d88cf260b5e0eb0b1f4b31b'
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (5110) and ("id") <= (7206)) = 2094
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."price_version" x where ("id") >= (5110) and ("id") <= (7206)) = '4146f6ac38a25307a57ff23e3225f460'
  and (select count(*) from dpg_catalog."voucher" x where true) = 1090
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."voucher" x where true) = '4bd41d52176b67dc3fed656b156a6b90'
  and (select count(*) from dpg_catalog."relation" x where true) = 2563
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."relation" x where true) = 'ff4e0d7269e95930f276cbaf8a6b7888') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2981888 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.price_version'::regclass)
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (1) and ("id") <= (5109)) = 0
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (5110) and ("id") <= (7206)) = 0
  and (select count(*) from dpg_catalog."voucher" x where true) = 0
  and (select count(*) from dpg_catalog."relation" x where true) = 0) end as ok
