DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$DELETE FROM dpg_catalog."relation" x WHERE true;
DELETE FROM dpg_catalog."voucher" x WHERE true;
DELETE FROM dpg_catalog."price_version" x WHERE ("id") >= (5110) and ("id") <= (7206);
DELETE FROM dpg_catalog."price_version" x WHERE ("id") >= (1) and ("id") <= (5109);
$b$;
END $tm$;
