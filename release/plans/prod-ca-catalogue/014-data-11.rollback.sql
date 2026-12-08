DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."content" x WHERE ("id") >= (6976) and ("id") <= (7043);
DELETE FROM dpg_catalog."content" x WHERE ("id") >= (5812) and ("id") <= (6975);
DELETE FROM dpg_catalog."content" x WHERE ("id") >= (2012) and ("id") <= (5811);
$b$;
END $tm$;
