DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."attribute_value" x WHERE ("id") >= (1) and ("id") <= (4134);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (91462) and ("id") <= (92861);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (82084) and ("id") <= (91461);
$b$;
END $tm$;
