DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."attribute_value" x WHERE ("id") >= (22854) and ("id") <= (27310);
DELETE FROM dpg_catalog."attribute_value" x WHERE ("id") >= (4135) and ("id") <= (22853);
$b$;
END $tm$;
