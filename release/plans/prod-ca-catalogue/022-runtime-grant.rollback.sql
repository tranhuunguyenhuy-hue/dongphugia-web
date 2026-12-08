DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$REVOKE dpg_catalog_runtime FROM "dpg_public_catalogue";
$b$;
END $tm$;
