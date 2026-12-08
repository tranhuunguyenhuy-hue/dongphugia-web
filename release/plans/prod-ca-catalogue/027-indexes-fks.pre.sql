select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."brand") = 2
  and (select count(*) from dpg_catalog."import_batch") = 159
  and (select count(*) from dpg_catalog."source_document") = 6420
  and (select count(*) from dpg_catalog."attribute_def") = 26
  and (select count(*) from dpg_catalog."attribute_applicability") = 67
  and (select count(*) from dpg_catalog."product") = 6420
  and (select count(*) from dpg_catalog."sku") = 6887
  and (select count(*) from dpg_catalog."code") = 7627
  and (select count(*) from dpg_catalog."code_conflict") = 6
  and (select count(*) from dpg_catalog."price") = 4624
  and (select count(*) from dpg_catalog."price_version") = 7192
  and (select count(*) from dpg_catalog."voucher") = 1090
  and (select count(*) from dpg_catalog."relation") = 2563
  and (select count(*) from dpg_catalog."legacy_link") = 6539
  and (select count(*) from dpg_catalog."exception") = 67
  and (select count(*) from dpg_catalog."eligibility_exception") = 0
  and (select count(*) from dpg_catalog."series") = 0
  and (select count(*) from dpg_catalog."product_series") = 0
  and (select count(*) from dpg_catalog."media") = 38640
  and (select count(*) from dpg_catalog."attribute_value") = 17401
  and (select count(*) from dpg_catalog."content") = 4031
  and (select count(*) from dpg_catalog."legacy_content_public") = 3388
  and (select count(*) from dpg_catalog."legacy_document") = 16205
  and (select count(*) from dpg_catalog."legacy_url_inventory") = 6019
  and not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'dpg_catalog'::regnamespace and k.contype = 'f') as ok
