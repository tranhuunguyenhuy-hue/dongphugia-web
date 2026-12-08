SELECT (SELECT count(*) FROM dpg_catalog.legacy_document WHERE source->>'part' = '2') = 8103
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_document WHERE source->>'part' = '2' AND state = 'public' AND url !~ '^https://') AS ok;
