select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."brand" x where true) = 2
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."code" collate "C"), '')) from dpg_catalog."brand" x where true) = '76352ca14ce4a2461bf9da2bcea33075'
  and (select count(*) from dpg_catalog."import_batch" x where true) = 159
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."import_batch" x where true) = '55a677c8c5602f838f65b16166d7f4b6'
  and (select count(*) from dpg_catalog."source_document" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."source_document" x where true) = 'e3780b02789b28d04f60d3d59a6f5292'
  and (select count(*) from dpg_catalog."attribute_def" x where true) = 26
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."key" collate "C"), '')) from dpg_catalog."attribute_def" x where true) = '663047a6656caf526f366ff27a06f48e'
  and (select count(*) from dpg_catalog."attribute_applicability" x where true) = 67
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."type48" collate "C", x."attribute_key" collate "C"), '')) from dpg_catalog."attribute_applicability" x where true) = '6fddf422b4ff99a55019173b173de179') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."brand" x where true) = 2
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."code" collate "C"), '')) from dpg_catalog."brand" x where true) = '76352ca14ce4a2461bf9da2bcea33075'
  and (select count(*) from dpg_catalog."import_batch" x where true) = 159
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."import_batch" x where true) = '55a677c8c5602f838f65b16166d7f4b6'
  and (select count(*) from dpg_catalog."source_document" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."source_document" x where true) = 'e3780b02789b28d04f60d3d59a6f5292'
  and (select count(*) from dpg_catalog."attribute_def" x where true) = 26
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."key" collate "C"), '')) from dpg_catalog."attribute_def" x where true) = '663047a6656caf526f366ff27a06f48e'
  and (select count(*) from dpg_catalog."attribute_applicability" x where true) = 67
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."type48" collate "C", x."attribute_key" collate "C"), '')) from dpg_catalog."attribute_applicability" x where true) = '6fddf422b4ff99a55019173b173de179') end as ok
