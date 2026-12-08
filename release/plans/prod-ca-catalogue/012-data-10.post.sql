select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (59125) and ("id") <= (70812)) = 4210
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (59125) and ("id") <= (70812)) = '62815dc574c1b63f46a26ca4712c0c0b'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (70813) and ("id") <= (82083)) = 4197
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (70813) and ("id") <= (82083)) = '76a94eddeced72dd09a7fdf5ba8c8ccd' as ok
