DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DROP SCHEMA IF EXISTS dpg_catalog CASCADE;
DROP ROLE IF EXISTS dpg_catalog_runtime;
DROP ROLE IF EXISTS dpg_catalog_ro;
DROP ROLE IF EXISTS dpg_catalog_rw;
$b$;
END $tm$;
