-- #670 Homepage sale listing from true pricing data (Owner priority 2026-12-08). TEST only.
-- Buyable, publicly listable SKUs whose valid accepted list price is above the current price (no campaign, no countdown).
-- Same pattern as read_public_voucher_skus: STABLE SECURITY DEFINER, fixed search_path, EXECUTE only for dpg_catalog_ro,
-- no table/view grant. The price pre-filter keeps it far below the statement timeout (the full public_option scan is not).
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_sale_skus(types text[] DEFAULT NULL)
RETURNS TABLE(sku_id bigint, product_id bigint, type48 text, price numeric, list_price numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
WITH p AS MATERIALIZED (
  SELECT pr.sku_id FROM dpg_catalog.price pr WHERE pr.status = 'valid' AND pr.price > 0 AND pr.list_price > pr.price
), o AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.type48, o.price, o.list_price FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM p)) AND o.market = 'VN' AND o.can_buy AND o.price > 0 AND o.list_price > o.price
)
SELECT o.sku_id, o.product_id, o.type48, o.price, o.list_price FROM o WHERE types IS NULL OR o.type48 = ANY(types)
$function$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_sale_skus(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_sale_skus(text[]) TO dpg_catalog_ro;
