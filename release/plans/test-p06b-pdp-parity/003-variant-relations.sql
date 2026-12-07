-- #670 B1 (Owner/PM GO 7491767349): evidenced cross-Product variant relations for TOTO/INAX. TEST only.
-- Source: Production products.variant_group (legacy variant groups, 2026-12-08 SELECT export, 510 multi-member groups / 3,434 rows) joined
-- through dpg_catalog.legacy_link to SKUs and loaded into the TEST ledger dpg_parity.group_member (md5 pinned in the precheck).
-- A group becomes verified `configuration_of` relations (member -> anchor = lowest SKU id) ONLY when all of this holds at apply time:
-- >= 2 members that each have a PDP (publicly listable, or an information-only display row from public_display_option), one brand, at most one
-- classified top-level product group, no SKU repeated, members span more than one Product, and no member already sits in a configuration_of
-- relation. No blanket merge, no new SKU, no activation.
WITH m AS (
  SELECT gm.group_idx, gm.vtype, gm.legacy_product_id, gm.sku_id, e.brand, left(coalesce(e.type48, ''), 3) AS tg, e.product_id
  FROM dpg_parity.group_member gm
  JOIN (SELECT sku_id, product_id, brand, type48 FROM dpg_catalog.sku_eligibility WHERE market = 'VN' AND can_list
        UNION ALL SELECT sku_id, product_id, brand, type48 FROM dpg_catalog.public_display_option) e ON e.sku_id = gm.sku_id
), used AS (
  SELECT from_sku_id AS s FROM dpg_catalog.relation WHERE kind = 'configuration_of' AND from_sku_id IS NOT NULL
  UNION SELECT to_sku_id FROM dpg_catalog.relation WHERE kind = 'configuration_of' AND to_sku_id IS NOT NULL
), ok AS (
  SELECT group_idx FROM m GROUP BY group_idx
  HAVING count(*) >= 2 AND count(DISTINCT brand) = 1 AND count(DISTINCT tg) FILTER (WHERE tg <> '') <= 1 AND count(DISTINCT sku_id) = count(*)
     AND count(DISTINCT product_id) > 1 AND NOT bool_or(sku_id IN (SELECT s FROM used))
), a AS (
  SELECT DISTINCT ON (m.group_idx) m.group_idx, m.sku_id AS anchor_sku, m.legacy_product_id AS anchor_legacy
  FROM m JOIN ok USING (group_idx) ORDER BY m.group_idx, m.sku_id
)
INSERT INTO dpg_catalog.relation (kind, from_sku_id, to_sku_id, state, evidence)
SELECT 'configuration_of', m.sku_id, a.anchor_sku, 'verified',
  jsonb_build_object('origin', 'legacy-variant-group', 'source', 'production products.variant_group, 2026-12-08 export',
    'group_idx', m.group_idx, 'variant_type', m.vtype, 'from_legacy_id', m.legacy_product_id, 'to_legacy_id', a.anchor_legacy)
FROM m JOIN a USING (group_idx)
WHERE m.sku_id <> a.anchor_sku;
