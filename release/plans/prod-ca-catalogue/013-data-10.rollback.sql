DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."content" x WHERE ("id") >= (1) and ("id") <= (2011);
DELETE FROM dpg_catalog."attribute_value" x WHERE ("id") >= (35253) and ("id") <= (35710);
DELETE FROM dpg_catalog."attribute_value" x WHERE ("id") >= (27311) and ("id") <= (35252);
$b$;
END $tm$;
