-- Evaluated before apply as well as after: false until the 2,370 relations of the 406 linked groups exist.
SELECT (SELECT count(*) FROM dpg_catalog.relation WHERE kind = 'configuration_of' AND state = 'verified' AND evidence ->> 'origin' = 'legacy-variant-group') = 2370
   AND (SELECT count(DISTINCT to_sku_id) FROM dpg_catalog.relation WHERE evidence ->> 'origin' = 'legacy-variant-group') = 406 AS ok;
