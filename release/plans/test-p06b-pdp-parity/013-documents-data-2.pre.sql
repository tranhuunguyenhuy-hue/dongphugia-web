SELECT to_regclass('dpg_catalog.legacy_document') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_document WHERE source->>'part' = '2') AS ok;
