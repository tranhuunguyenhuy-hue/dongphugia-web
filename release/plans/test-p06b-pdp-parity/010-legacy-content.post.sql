SELECT (SELECT count(*) FROM dpg_catalog.legacy_content_public WHERE evidence->>'plan_step' = 'p06b-legacy-content-010') >= 1900
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_content_public l JOIN dpg_catalog.content c ON c.product_id = l.product_id AND c.status = 'approved' AND c.locale = 'vi'
                   WHERE l.evidence->>'plan_step' = 'p06b-legacy-content-010')
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_content_public WHERE evidence->>'plan_step' = 'p06b-legacy-content-010' AND length(body) NOT BETWEEN 200 AND 4000) AS ok;
