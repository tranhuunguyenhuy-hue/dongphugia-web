-- #670 B5 (Owner/PM GO 7491767349): exact / adapter legacy links for TOTO/INAX Production products that had no verified link. TEST only.
-- Evidence: the Production product code (products.sku, upper-cased, whitespace removed) equals the CA SKU code for the same brand (exact), or
-- equals it once the `#` of a TOTO code is dropped (adapter_rule, same rule name as the existing 132 links). 29 rows; every SKU is unique and
-- none was linked to another legacy product. Slugs are the Production slugs (2026-12-08 SELECT). No SKU is created, nothing is activated.
INSERT INTO dpg_catalog.legacy_link (sku_id, legacy_product_id, legacy_slug, match, rule)
SELECT v.sku_id, v.legacy_product_id, v.legacy_slug, v.match, v.rule
FROM (VALUES
  (153, 220, 'chau-rua-lavabo-duong-vanh-toto-l501c-l501c-w', 'adapter_rule', 'TOTO code written without #'),
  (1723, 302, 'voi-bep-cam-ung-inax-sf-nb454sx-j-6128', 'exact', 'same code'),
  (1730, 303, 'voi-bep-inax-sfv-30-4070', 'exact', 'same code'),
  (1725, 304, 'voi-bep-inax-sfv-17-2256', 'exact', 'same code'),
  (1724, 305, 'voi-bep-inax-sfv-1013sx-1037', 'exact', 'same code'),
  (1734, 308, 'voi-bep-inax-sfv-802s-1042', 'exact', 'same code'),
  (1728, 309, 'voi-bep-inax-sfv-21-1046', 'exact', 'same code'),
  (1727, 310, 'voi-bep-inax-sfv-2011s-2257', 'exact', 'same code'),
  (1731, 311, 'voi-bep-inax-sfv-302s-3338', 'exact', 'same code'),
  (1603, 312, 'voi-bep-da-nang-kem-loi-loc-nuoc-inax-jf-ab466syx-6129', 'exact', 'same code'),
  (1733, 313, 'voi-bep-nong-lanh-inax-sfv-800s-6130', 'exact', 'same code'),
  (1732, 314, 'voi-bep-nong-lanh-inax-sfv-303s-6131', 'exact', 'same code'),
  (1729, 315, 'voi-bep-lanh-inax-sfv-29-6132', 'exact', 'same code'),
  (1726, 316, 'voi-bep-lanh-inax-sfv-18-6133', 'exact', 'same code'),
  (1735, 317, 'voi-bep-day-rut-nong-lanh-inax-sfv-900sx-13586', 'exact', 'same code'),
  (1736, 318, 'voi-bep-day-rut-nong-lanh-inax-sfv-907sx-13587', 'exact', 'same code'),
  (1188, 319, 'voi-bep-toto-tx606kes', 'exact', 'same code'),
  (1187, 320, 'voi-bep-toto-tx605kesbr', 'exact', 'same code'),
  (1186, 322, 'voi-bep-toto-tx603km', 'exact', 'same code'),
  (129, 323, 'voi-bep-gat-gu-nong-lanh-toto-dk307an', 'exact', 'same code'),
  (1189, 324, 'voi-rua-chen-nong-lanh-toto-tx608knbr', 'exact', 'same code'),
  (1146, 326, 'voi-bep-nong-lanh-toto-cres-ttkc301fv', 'exact', 'same code'),
  (833, 327, 'voi-bep-nong-lanh-toto-day-rut-tks05305ja-day-rut-doi-che-do-phun-o-dau-voi', 'exact', 'same code'),
  (832, 328, 'voi-bep-nong-lanh-toto-tks05304j-doi-che-do-phun-o-dau-voi', 'exact', 'same code'),
  (834, 329, 'voi-bep-nong-lanh-toto-tks05316j', 'exact', 'same code'),
  (831, 330, 'voi-bep-nong-lanh-toto-tks05303j-doi-che-do-phun-o-mieng-voi', 'exact', 'same code'),
  (684, 35756, 'tay-sen-tam-toto-tbw01010a-2477-vang-mo-tbw01010a-bfg', 'exact', 'same code'),
  (685, 35757, 'tay-sen-tam-toto-tbw01010a-2477-den-mo-tbw01010a-mbl', 'exact', 'same code'),
  (1185, 36217, 'voi-bep-toto-tx603kcs', 'exact', 'same code')
) AS v(sku_id, legacy_product_id, legacy_slug, match, rule)
WHERE NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.legacy_product_id = v.legacy_product_id OR l.sku_id = v.sku_id);
