DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."price" x WHERE true;
DELETE FROM dpg_catalog."code_conflict" x WHERE true;
DELETE FROM dpg_catalog."code" x WHERE true;
DELETE FROM dpg_catalog."sku" x WHERE ("id") >= (7760) and ("id") <= (13571);
$b$;
END $tm$;
