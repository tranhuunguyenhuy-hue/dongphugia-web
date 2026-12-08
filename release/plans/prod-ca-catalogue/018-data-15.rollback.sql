DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."legacy_document" x WHERE ("legacy_document_id") >= (41079) and ("legacy_document_id") <= (54080);
DELETE FROM dpg_catalog."legacy_document" x WHERE ("legacy_document_id") >= (36391) and ("legacy_document_id") <= (41078);
$b$;
END $tm$;
