DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."sku" x WHERE ("id") >= (1) and ("id") <= (7759);
DELETE FROM dpg_catalog."product" x WHERE true;
$b$;
END $tm$;
