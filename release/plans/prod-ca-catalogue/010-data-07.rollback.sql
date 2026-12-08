DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."media" x WHERE ("id") >= (70813) and ("id") <= (82083);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (59125) and ("id") <= (70812);
DELETE FROM dpg_catalog."media" x WHERE ("id") >= (48909) and ("id") <= (59124);
$b$;
END $tm$;
