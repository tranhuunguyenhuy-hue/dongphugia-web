select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (82084) and ("id") <= (91461)) = 4188
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (82084) and ("id") <= (91461)) = '45d90448e98855b0d058e04d9716bd8d'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (91462) and ("id") <= (92861)) = 1289
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (91462) and ("id") <= (92861)) = '5e052b2155fd8ce35bfb5c560da24b8a'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (1) and ("id") <= (4134)) = 4134
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (1) and ("id") <= (4134)) = '3efde17dca43e6f7d1ee77b037b1c745') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (82084) and ("id") <= (91461)) = 4188
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (82084) and ("id") <= (91461)) = '45d90448e98855b0d058e04d9716bd8d'
  and (select count(*) from dpg_catalog."media" x where ("id") >= (91462) and ("id") <= (92861)) = 1289
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."media" x where ("id") >= (91462) and ("id") <= (92861)) = '5e052b2155fd8ce35bfb5c560da24b8a'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (1) and ("id") <= (4134)) = 4134
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (1) and ("id") <= (4134)) = '3efde17dca43e6f7d1ee77b037b1c745') end as ok
