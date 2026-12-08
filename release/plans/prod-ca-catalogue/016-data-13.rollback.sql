DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."legacy_document" x WHERE ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693);
DELETE FROM dpg_catalog."legacy_content_public" x WHERE ("product_id") >= (9214) and ("product_id") <= (13550);
$b$;
END $tm$;
