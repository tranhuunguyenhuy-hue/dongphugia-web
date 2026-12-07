-- Evaluated before apply as well as after: false until the relations of the linked groups exist (406 listable-only groups / 2,370 relations
-- were the floor measured before display members were admitted).
SELECT (SELECT count(*) FROM dpg_catalog.relation WHERE kind = 'configuration_of' AND state = 'verified' AND evidence ->> 'origin' = 'legacy-variant-group') >= 2370
   AND (SELECT count(DISTINCT to_sku_id) FROM dpg_catalog.relation WHERE evidence ->> 'origin' = 'legacy-variant-group') >= 406 AS ok;
