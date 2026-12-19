-- R05 Production plan of the #771 B+ function. Function body, signature, options, ACL and comment are byte-identical to
-- test-search-candidates/001-search-function.sql (applied and accepted on TEST); only CREATE -> CREATE OR REPLACE, so the TEST chain of this
-- plan can re-apply it over the identical TEST function (the precheck admits only that exact body, by md5). In Production it is absent: CREATE.
-- #771 B+ Lean Search (Owner-approved scope 7860670295): candidate-first search read for search/suggest.
-- The Search Focus read scans every public option (public_code_lookup / public_option are security_barrier views; a LIKE or regex filter
-- is not leakproof, so it runs after the full view; ~390 ms floor). This function finds CANDIDATES on the base tables first (VN code prefix on
-- dpg_catalog.code; folded name on dpg_catalog.product) and lets public_option decide what is public, probed by id in ordered chunks that stop
-- at 60 hits. Output = the Search Focus searchRows output (same rows, same order; verified on TEST before this plan), only public_option fields.
-- SECURITY DEFINER is needed because the public reader has no SELECT on code/product; nothing from those tables is returned.
-- search_path is pg_catalog then pg_temp (temporary objects last, PostgreSQL 17 CREATE FUNCTION guidance); every object is schema-qualified.
-- Inputs are bounded (key <= 80 chars, <= 6 tokens of <= 80 chars, limit 1..60); the name pattern is built here from literal tokens
-- (every non-alphanumeric character escaped or bracketed), never taken from the caller. EXECUTE for the public reader only.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_search(p_key text, p_tokens text[], p_limit integer DEFAULT 24)
RETURNS TABLE(sku_id bigint, product_id bigint, brand text, mfr_code text, name text, type48 text, option_label text, price numeric,
  list_price numeric, can_buy boolean, can_quote boolean, image_url text, image_state text, market text, sale_price numeric, price_basis text,
  can_index boolean, exact boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $f$
#variable_conflict use_column
DECLARE
  v_key text := left(coalesce(p_key, ''), 80);
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_pats text[];
  c_skus bigint[] := '{}'; c_exact boolean[] := '{}';
  h_sku bigint[] := '{}'; h_exact boolean[] := '{}'; h_prod bigint[] := '{}';
  n_cand bigint[] := '{}'; n_hit bigint[] := '{}';
  v_chunk bigint[]; v_hs bigint[]; v_hx boolean[]; v_hn bigint[];
  v_from integer; v_size integer;
BEGIN
  -- Folded-name patterns, one per token: a fold target (a e i o u y d) matches every character folding maps to it; ASCII letters/digits
  -- are literal; other ASCII characters are escaped; any other character is bracketed (literal). Same construction as foldPattern().
  SELECT coalesce(array_agg(x.p ORDER BY x.n), '{}') INTO v_pats FROM (
    SELECT u.n, string_agg(CASE ch.c
        WHEN 'a' THEN '[aàáạảãâầấậẩẫăằắặẳẵ]' WHEN 'e' THEN '[eèéẹẻẽêềếệểễ]' WHEN 'i' THEN '[iìíịỉĩ]' WHEN 'o' THEN '[oòóọỏõôồốộổỗơờớợởỡ]'
        WHEN 'u' THEN '[uùúụủũưừứựửữ]' WHEN 'y' THEN '[yỳýỵỷỹ]' WHEN 'd' THEN '[dđ]'
        ELSE CASE WHEN ascii(ch.c) BETWEEN 97 AND 122 OR ascii(ch.c) BETWEEN 48 AND 57 THEN ch.c WHEN ascii(ch.c) < 128 THEN '\' || ch.c
          ELSE '[' || ch.c || ']' END END, '' ORDER BY ch.i) AS p
    FROM unnest(p_tokens[1:6]) WITH ORDINALITY u(t, n), unnest(string_to_array(left(u.t, 80), NULL)) WITH ORDINALITY ch(c, i)
    WHERE u.t <> '' GROUP BY u.n) x;

  -- Code hits: VN codes starting with the key, one row per SKU (exact when a code equals the key), in Search Focus order
  -- (exact first, then SKU id); public ones kept, probed in growing chunks (128, 512, 2048, ...) until 60.
  IF v_key <> '' THEN
    SELECT coalesce(array_agg(c.sku_id ORDER BY c.exact DESC, c.sku_id), '{}'), coalesce(array_agg(c.exact ORDER BY c.exact DESC, c.sku_id), '{}')
      INTO c_skus, c_exact
      FROM (SELECT k.sku_id, bool_or(k.code_key = v_key) AS exact FROM dpg_catalog.code k
            WHERE k.market = 'VN' AND starts_with(k.code_key, v_key) GROUP BY k.sku_id) c;
    v_from := 1; v_size := 128;
    WHILE v_from <= cardinality(c_skus) AND cardinality(h_sku) < 60 LOOP
      v_chunk := c_skus[v_from : v_from + v_size - 1];
      SELECT coalesce(array_agg(u.sku ORDER BY u.ord), '{}'), coalesce(array_agg(u.ex ORDER BY u.ord), '{}') INTO v_hs, v_hx
        FROM unnest(v_chunk, c_exact[v_from : v_from + v_size - 1]) WITH ORDINALITY u(sku, ex, ord)
        WHERE u.sku IN (SELECT o.sku_id FROM dpg_catalog.public_option o WHERE o.sku_id = ANY (v_chunk));
      h_sku := h_sku || v_hs; h_exact := h_exact || v_hx;
      v_from := v_from + v_size; v_size := v_size * 4;
    END LOOP;
    h_sku := h_sku[1:60]; h_exact := h_exact[1:60];
    SELECT coalesce(array_agg(o.product_id), '{}') INTO h_prod FROM dpg_catalog.public_option o WHERE o.sku_id = ANY (h_sku);
  END IF;

  -- Name hits: products whose name matches every token, not already a code hit, with at least one public option that has a code row,
  -- in product id order; probed in the same chunks until 60.
  IF cardinality(v_pats) > 0 THEN
    SELECT coalesce(array_agg(p.id ORDER BY p.id), '{}') INTO n_cand FROM dpg_catalog.product p
      WHERE lower(COALESCE(p.display_name, p.official_title)) ~ ALL (v_pats) AND p.id <> ALL (h_prod);
    v_from := 1; v_size := 128;
    WHILE v_from <= cardinality(n_cand) AND cardinality(n_hit) < 60 LOOP
      v_chunk := n_cand[v_from : v_from + v_size - 1];
      SELECT coalesce(array_agg(DISTINCT o.product_id ORDER BY o.product_id), '{}') INTO v_hn
        FROM dpg_catalog.public_option o
        WHERE o.product_id = ANY (v_chunk) AND EXISTS (SELECT 1 FROM dpg_catalog.code k WHERE k.sku_id = o.sku_id);
      n_hit := n_hit || v_hn;
      v_from := v_from + v_size; v_size := v_size * 4;
    END LOOP;
    n_hit := n_hit[1:60];
  END IF;

  -- Rows: code hits keep their SKU; a name hit shows its cheapest VN option; both read from public_option by id; Search Focus order.
  RETURN QUERY
    WITH hc AS (SELECT u.sid, u.ex FROM unnest(h_sku, h_exact) u(sid, ex)),
    rep AS (SELECT DISTINCT ON (o.product_id) o.sku_id AS sid FROM dpg_catalog.public_option o
            WHERE o.product_id = ANY (n_hit) AND o.market = 'VN' ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id),
    hits AS MATERIALIZED (SELECT hc.sid, hc.ex, 0 AS src FROM hc UNION ALL SELECT rep.sid, false, 1 FROM rep),
    po AS MATERIALIZED (SELECT o.sku_id, o.product_id, o.brand, o.mfr_code, o.name, o.type48, o.option_label, o.price, o.list_price, o.can_buy,
            o.can_quote, o.image_url, o.image_state, o.market, o.sale_price, o.price_basis, o.can_index
            FROM dpg_catalog.public_option o WHERE o.sku_id = ANY (ARRAY(SELECT h.sid FROM hits h)) AND o.market = 'VN')
    SELECT po.sku_id, po.product_id, po.brand, po.mfr_code, po.name, po.type48, po.option_label, po.price::numeric, po.list_price::numeric,
           po.can_buy, po.can_quote, po.image_url, po.image_state, po.market, po.sale_price::numeric, po.price_basis, po.can_index, h.ex
    FROM hits h JOIN po ON po.sku_id = h.sid
    ORDER BY h.ex DESC, h.src, upper(po.mfr_code), po.sku_id LIMIT v_limit;
END
$f$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_search(text, text[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_search(text, text[], integer) TO dpg_catalog_ro;
COMMENT ON FUNCTION dpg_catalog.read_public_search(text, text[], integer) IS '#771 B+ candidate-first search/suggest read; public_option fields only; EXECUTE dpg_catalog_ro only';
