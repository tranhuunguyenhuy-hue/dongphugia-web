DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."attribute_applicability" x WHERE true;
DELETE FROM dpg_catalog."attribute_def" x WHERE true;
DELETE FROM dpg_catalog."source_document" x WHERE true;
DELETE FROM dpg_catalog."import_batch" x WHERE true;
DELETE FROM dpg_catalog."brand" x WHERE true;
$b$;
END $tm$;
