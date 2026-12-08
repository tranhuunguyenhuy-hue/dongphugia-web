DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."media" x WHERE ("id") >= (19895) and ("id") <= (48906);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (12508) and ("id") <= (19894);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (8324) and ("id") <= (12507);
$b$;
END $tm$;
