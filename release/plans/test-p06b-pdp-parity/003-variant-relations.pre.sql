SELECT to_regclass('dpg_parity.group_member') IS NOT NULL
   AND (SELECT md5(string_agg(group_idx || ':' || vtype || ':' || legacy_product_id || ':' || coalesce(sku_id::text, '-'), ',' ORDER BY legacy_product_id))
        FROM dpg_parity.group_member) = '91a77b12247227637345f6a1a0b62266'
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.relation WHERE evidence ->> 'origin' = 'legacy-variant-group') AS ok;
