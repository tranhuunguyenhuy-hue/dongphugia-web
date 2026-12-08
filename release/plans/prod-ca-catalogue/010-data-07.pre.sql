select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 4182
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 'c8c894f1c18c0c0ab5416bde2b206378'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (59125) and ("id") <= (70812)) = 4210
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (59125) and ("id") <= (70812)) = '62815dc574c1b63f46a26ca4712c0c0b'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (70813) and ("id") <= (82083)) = 4197
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (70813) and ("id") <= (82083)) = '76a94eddeced72dd09a7fdf5ba8c8ccd') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 5660672 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.media'::regclass)
  and (select count(*) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (59125) and ("id") <= (70812)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (70813) and ("id") <= (82083)) = 0) end as ok
