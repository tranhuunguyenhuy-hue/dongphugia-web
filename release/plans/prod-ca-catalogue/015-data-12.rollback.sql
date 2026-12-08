DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."legacy_content_public" x WHERE ("product_id") >= (5050) and ("product_id") <= (9212);
DELETE FROM dpg_catalog."legacy_content_public" x WHERE ("product_id") >= (126) and ("product_id") <= (5049);
$b$;
END $tm$;
