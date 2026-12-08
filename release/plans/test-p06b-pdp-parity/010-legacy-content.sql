-- #670 PDP content (Owner-approved 7497463758, PM GO 7498700582). TEST only.
-- Public legacy-description read path for the cards whose empty Vietnamese slot was filled from verified Production legacy descriptions
-- (dpg_legacy drafts, exact/adapter legacy link, ingest batches 231-235). Same deterministic cleaner as the existing rows (legacy-commercial-filter/2,
-- whole commercial/seller segments removed, no rewriting). Approved content and existing rows are never touched; insert-only and idempotent.
WITH src AS MATERIALIZED (
  SELECT c.id AS content_id, c.product_id, c.long_description AS d, c.evidence
  FROM dpg_catalog.content c
  WHERE c.authored_by = 'dpg_legacy' AND c.status = 'draft' AND c.locale = 'vi'
    AND c.evidence->>'source' = 'dpg_legacy' AND (c.evidence->>'legacy_product_id') IS NOT NULL
    AND c.product_id = ANY (ARRAY(SELECT DISTINCT product_id FROM dpg_catalog.public_card))
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.content a WHERE a.product_id = c.product_id AND a.status = 'approved')
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_content_public x WHERE x.product_id = c.product_id)
), sent AS MATERIALIZED (
  SELECT s.content_id, b.ob, x.os, btrim(x.part) AS part
  FROM src s
  CROSS JOIN LATERAL regexp_split_to_table(s.d, '\s+•\s+') WITH ORDINALITY AS b(bullet, ob)
  CROSS JOIN LATERAL regexp_split_to_table(b.bullet, '(?<=[.!?])\s+') WITH ORDINALITY AS x(part, os)
  WHERE btrim(x.part) <> ''
), marked AS MATERIALIZED (
  SELECT *, dpg_catalog.legacy_commercial_segment(part) AS drop FROM sent
), bullets AS MATERIALIZED (
  SELECT content_id, ob, string_agg(part, ' ' ORDER BY os) FILTER (WHERE NOT drop) AS kept
  FROM marked GROUP BY content_id, ob
), numbered AS MATERIALIZED (
  SELECT content_id, ob, kept, row_number() OVER (PARTITION BY content_id ORDER BY ob) AS rn FROM bullets WHERE kept IS NOT NULL
), joined AS MATERIALIZED (
  SELECT content_id, string_agg(CASE WHEN rn = 1 THEN kept ELSE '• ' || kept END, E'\n' ORDER BY ob) AS kept FROM numbered GROUP BY content_id
), stats AS MATERIALIZED (
  SELECT content_id, count(*) AS total, count(*) FILTER (WHERE drop) AS removed,
         coalesce(array_agg(encode(sha256(convert_to(part, 'UTF8')), 'hex') ORDER BY ob, os) FILTER (WHERE drop), '{}') AS removed_sha
  FROM marked GROUP BY content_id
)
INSERT INTO dpg_catalog.legacy_content_public (product_id, content_id, legacy_product_id, body, segments_total, segments_removed, removed_sha256, cleaner_version, evidence)
SELECT s.product_id, s.content_id, (s.evidence->>'legacy_product_id')::bigint, j.kept, t.total, t.removed, t.removed_sha, 'legacy-commercial-filter/2',
       s.evidence || jsonb_build_object('content_id', s.content_id, 'derived_from', 'dpg_catalog.content(dpg_legacy draft)', 'plan_step', 'p06b-legacy-content-010',
                                        'kept_sha256', encode(sha256(convert_to(j.kept, 'UTF8')), 'hex'))
FROM src s JOIN joined j ON j.content_id = s.content_id JOIN stats t ON t.content_id = s.content_id
WHERE length(j.kept) BETWEEN 200 AND 4000
ON CONFLICT DO NOTHING;
