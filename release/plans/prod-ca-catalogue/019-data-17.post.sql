select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (5812) and ("id") <= (6975)) = 1164
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (5812) and ("id") <= (6975)) = '4769baf662e2cbcccb807cacb0edabac'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (6976) and ("id") <= (7043)) = 68
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (6976) and ("id") <= (7043)) = 'aa27002426f60b57648065c7a879e143' as ok
