DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."media" x WHERE ("id") >= (4139) and ("id") <= (8323);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (1) and ("id") <= (4138);
DELETE FROM dpg_catalog."exception" x WHERE true;
DELETE FROM dpg_catalog."legacy_link" x WHERE true;
$b$;
END $tm$;
