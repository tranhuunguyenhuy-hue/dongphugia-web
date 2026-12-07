SELECT to_regclass('dpg_catalog.legacy_content_public') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_content_public WHERE evidence->>'plan_step' = 'p06b-legacy-content-010') AS ok;
