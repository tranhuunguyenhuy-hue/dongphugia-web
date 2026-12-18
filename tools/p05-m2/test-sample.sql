BEGIN READ ONLY;
WITH sample AS (SELECT o.product_id::text AS product,o.mfr_code AS sku,o.brand,o.market,c.name,o.type48 AS type,o.option_label AS finish,
 o.price,o.list_price AS old,o.can_buy AS buy,o.can_quote AS quote,o.image_url AS media,o.image_state,
 ARRAY(SELECT DISTINCT l.code_key FROM dpg_catalog.public_code_lookup l WHERE l.sku_id=o.sku_id AND l.code_key=o.mfr_code) AS aliases
FROM dpg_catalog.public_option o JOIN dpg_catalog.public_card c USING(product_id) WHERE o.brand='TOTO' AND o.market='VN' AND o.mfr_code IN ('TLG03308BB','TLG03308BB#MBL','TLG01309BB#BBR','TLG01309BB#BFG','TLG01309BB#BN','TLG01309BB#PBR','TLG01309BB#PFG','TLG01309BB#PN'))
SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "capturedAt",'uybumsnyqpwcidjxmfsv' AS ref,current_user AS role,current_setting('transaction_read_only') AS "readOnly",
 (SELECT count(*) FROM dpg_catalog.public_code_lookup WHERE code_key IN ('CS767CRW25#XW','L501CW','LT533RXW'))::int AS "heldHits",
 (SELECT json_agg(sample ORDER BY product,sku) FROM sample) AS options;
ROLLBACK;
