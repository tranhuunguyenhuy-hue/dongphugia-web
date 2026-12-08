DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$-- Existing read-only Hyperdrive login -> SET-only runtime hop (cannot inherit any Catalogue privilege; TEST proof chain).
GRANT dpg_catalog_runtime TO "dpg_public_catalogue" WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
$b$;
END $tm$;
