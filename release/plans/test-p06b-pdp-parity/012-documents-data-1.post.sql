SELECT (SELECT count(*) FROM dpg_catalog.legacy_document WHERE source->>'part' = '1') = 8102
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_document WHERE source->>'part' = '1' AND state = 'public' AND url !~ '^https://') AS ok;
