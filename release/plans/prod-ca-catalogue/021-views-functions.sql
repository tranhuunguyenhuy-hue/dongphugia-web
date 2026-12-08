DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$-- Read functions and views (public contract). Views are created in dependency order.
CREATE VIEW dpg_catalog."attribute_effective" AS
SELECT DISTINCT ON (sku_id, product_id, attribute_key) sku_id,
    product_id,
    attribute_key,
    source,
    state,
    value_text,
    value_num,
    value_unit,
    value_json,
    raw_text,
    evidence,
    updated_at
   FROM dpg_catalog.attribute_value v
  ORDER BY sku_id, product_id, attribute_key, (state = 'unknown'::text), (
        CASE source
            WHEN 'official_pdf'::text THEN 1
            WHEN 'official_page'::text THEN 2
            WHEN 'editorial_verified'::text THEN 3
            ELSE 4
        END), id;
GRANT SELECT ON TABLE dpg_catalog."attribute_effective" TO "dpg_catalog_rw";
CREATE VIEW dpg_catalog."attribute_required" AS
SELECT t.type48,
    d.key AS attribute_key,
    d.scope,
    COALESCE(x.requirement, g.requirement) AS requirement
   FROM ( SELECT DISTINCT p.type48
           FROM dpg_catalog.product p
          WHERE p.type48 IS NOT NULL) t
     CROSS JOIN dpg_catalog.attribute_def d
     LEFT JOIN dpg_catalog.attribute_applicability x ON x.type48 = t.type48 AND x.attribute_key = d.key
     LEFT JOIN dpg_catalog.attribute_applicability g ON g.type48 = split_part(t.type48, '.'::text, 1) AND g.attribute_key = d.key
  WHERE COALESCE(x.requirement, g.requirement) IS NOT NULL;
GRANT SELECT ON TABLE dpg_catalog."attribute_required" TO "dpg_catalog_rw";
CREATE VIEW dpg_catalog."sku_readiness" AS
SELECT s.id AS sku_id,
    s.product_id,
    s.brand,
    s.market,
    s.mfr_code,
    s.option_label,
    s.is_option,
    s.status,
    p.product_key,
    p.type48,
    p.kind,
    p.lifecycle,
    p.type48 IS NOT NULL AND p.type48 <> 'OUT_OF_SCOPE_KITCHEN'::text AS type_ok,
    COALESCE(p.display_name, p.official_title) IS NOT NULL AS name_ok,
    md.media_any,
    md.media_mfr,
    md.media_dpg,
    s.specs <> '[]'::jsonb OR s.dimensions IS NOT NULL AS specs_any,
    cardinality(s.essential_missing) = 0 AS essentials_ok,
    s.essential_missing <@ s.essential_from_dpg AS essentials_ok_with_dpg,
    pr.sku_id IS NOT NULL AS priced,
    s.status = 'active'::text AND p.lifecycle = 'current'::text AND ((p.kind = ANY (ARRAY['item'::text, 'set'::text])) OR p.kind = 'part'::text AND p.type48 ~~ 'T10.%'::text) AND p.type48 IS NOT NULL AND p.type48 <> 'OUT_OF_SCOPE_KITCHEN'::text AND COALESCE(p.display_name, p.official_title) IS NOT NULL AND ((p.kind = ANY (ARRAY['item'::text, 'set'::text])) AND md.media_any OR p.kind = 'part'::text AND p.type48 ~~ 'T10.%'::text AND (EXISTS ( SELECT 1
           FROM dpg_catalog.media m
          WHERE m.sku_id = s.id AND (m.status = ANY (ARRAY['selected'::text, 'candidate'::text])) AND (m.role = ANY (ARRAY['photo'::text, 'option'::text])) AND (COALESCE(m.kind, 'photo'::text) = ANY (ARRAY['photo'::text, 'detail'::text, 'listing_derivative'::text])) AND (COALESCE(m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified, false) AND m.status = 'selected'::text OR NOT COALESCE(m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified, false) AND m.url ~~ 'https://dpg-products.b-cdn.net/%'::text)))) AS data_ready
   FROM dpg_catalog.sku s
     JOIN dpg_catalog.product p ON p.id = s.product_id
     LEFT JOIN dpg_catalog.price pr ON pr.sku_id = s.id AND pr.status = 'valid'::text
     CROSS JOIN LATERAL ( SELECT COALESCE(bool_or(true), false) AS media_any,
            COALESCE(bool_or(m.source = 'manufacturer_site'::text), false) AS media_mfr,
            COALESCE(bool_or(m.source = 'dpg_cdn'::text), false) AS media_dpg
           FROM dpg_catalog.media m
          WHERE m.status <> 'excluded'::text AND (m.role = ANY (ARRAY['photo'::text, 'option'::text])) AND (m.sku_id = s.id OR m.product_id = p.id AND m.sku_id IS NULL)) md;
GRANT SELECT ON TABLE dpg_catalog."sku_readiness" TO "dpg_catalog_rw";
CREATE VIEW dpg_catalog."sku_eligibility" AS
SELECT r.sku_id,
    r.product_id,
    r.brand,
    r.market,
    r.mfr_code,
    r.option_label,
    r.is_option,
    r.product_key,
    r.type48,
    r.kind,
    r.lifecycle,
    r.status,
    r.data_ready,
    r.priced,
    ib.identity_blocked,
    ex.permits AS exception_permits,
    NOT ib.identity_blocked AND (r.data_ready OR ('list'::text = ANY (ex.permits))) AS can_list,
    NOT ib.identity_blocked AND (r.data_ready OR ('index'::text = ANY (ex.permits))) AS can_index,
    NOT ib.identity_blocked AND (r.data_ready OR ('list'::text = ANY (ex.permits))) AND (r.data_ready OR ('buy'::text = ANY (ex.permits))) AND r.priced AS can_buy,
    NOT ib.identity_blocked AND (r.data_ready OR ('list'::text = ANY (ex.permits))) AND (r.data_ready OR ('quote'::text = ANY (ex.permits))) AS can_quote,
    NOT ib.identity_blocked AND NOT r.data_ready AND cardinality(ex.permits) > 0 AS via_exception
   FROM dpg_catalog.sku_readiness r
     CROSS JOIN LATERAL ( SELECT r.status <> 'active'::text OR r.lifecycle <> 'current'::text OR (r.kind <> ALL (ARRAY['item'::text, 'set'::text])) AND NOT (r.kind = 'part'::text AND r.type48 ~~ 'T10.%'::text) OR NOT r.type_ok OR NOT r.name_ok OR NOT (EXISTS ( SELECT 1
                   FROM dpg_catalog.product p
                  WHERE p.id = r.product_id AND p.source_document_id IS NOT NULL)) OR (EXISTS ( SELECT 1
                   FROM dpg_catalog.attribute_value v
                  WHERE v.state = 'conflict'::text AND (v.sku_id = r.sku_id OR v.product_id = r.product_id))) OR (EXISTS ( SELECT 1
                   FROM dpg_catalog.legacy_link l
                  WHERE l.sku_id = r.sku_id AND l.match = 'review'::text)) AND NOT (EXISTS ( SELECT 1
                   FROM dpg_catalog.legacy_link l
                  WHERE l.sku_id = r.sku_id AND (l.match = ANY (ARRAY['exact'::text, 'adapter_rule'::text])))) OR r.kind = 'part'::text AND r.type48 ~~ 'T10.%'::text AND NOT (EXISTS ( SELECT 1
                   FROM dpg_catalog.legacy_link l
                  WHERE l.sku_id = r.sku_id AND (l.match = ANY (ARRAY['exact'::text, 'adapter_rule'::text])))) OR r.kind = 'part'::text AND r.type48 ~~ 'T10.%'::text AND ((EXISTS ( SELECT 1
                   FROM dpg_catalog.code_conflict cc
                  WHERE cc.brand = r.brand AND cc.market = r.market AND cc.state = 'open'::text AND cc.code_key = upper(regexp_replace(r.mfr_code, '[[:space:]]'::text, ''::text, 'g'::text)))) OR (EXISTS ( SELECT 1
                   FROM dpg_catalog.code c
                     JOIN dpg_catalog.code_conflict cc ON cc.brand = c.brand AND cc.market = c.market AND cc.code_key = c.code_key AND cc.state = 'open'::text
                  WHERE c.sku_id = r.sku_id))) OR NOT (EXISTS ( SELECT 1
                   FROM dpg_catalog.media m
                  WHERE (m.sku_id = r.sku_id OR m.product_id = r.product_id AND m.sku_id IS NULL) AND (r.kind <> 'part'::text OR m.sku_id = r.sku_id) AND (m.status = ANY (ARRAY['selected'::text, 'candidate'::text])) AND (m.role = ANY (ARRAY['photo'::text, 'option'::text])) AND (COALESCE(m.kind, 'photo'::text) = ANY (ARRAY['photo'::text, 'detail'::text, 'listing_derivative'::text])) AND (COALESCE(m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified, false) AND m.status = 'selected'::text OR NOT COALESCE(m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified, false) AND m.url ~~ 'https://dpg-products.b-cdn.net/%'::text))) AS identity_blocked) ib
     CROSS JOIN LATERAL ( SELECT COALESCE(array_agg(DISTINCT x.permit), '{}'::text[]) AS permits
           FROM dpg_catalog.eligibility_exception e
             CROSS JOIN LATERAL unnest(e.permits) x(permit)
          WHERE e.sku_id = r.sku_id AND e.status = 'active'::text) ex;
GRANT SELECT ON TABLE dpg_catalog."sku_eligibility" TO "dpg_catalog_rw";
CREATE VIEW dpg_catalog."public_option" WITH (security_barrier=true) AS
SELECT e.sku_id,
    e.product_id,
    e.brand,
    e.market,
    e.mfr_code,
    e.option_label,
    e.is_option,
    e.product_key,
    e.type48,
    COALESCE(p.display_name, p.official_title) AS name,
    p.official_title,
    pr.price,
    pr.list_price,
    pr.sale_price,
    pr.basis AS price_basis,
    pr.sku_id IS NOT NULL AS priced,
    e.can_buy,
    e.can_quote,
    e.can_index,
    e.via_exception,
    img.url AS image_url,
    COALESCE(img.state, 'missing'::text) AS image_state
   FROM dpg_catalog.sku_eligibility e
     JOIN dpg_catalog.product p ON p.id = e.product_id
     LEFT JOIN dpg_catalog.price pr ON pr.sku_id = e.sku_id AND pr.status = 'valid'::text
     LEFT JOIN LATERAL ( SELECT d.url,
            d.state
           FROM ( SELECT m.id,
                    m.status,
                    m.kind,
                    m.hero_grade,
                    m.sku_id,
                    m.source,
                    m.selection_reason,
                        CASE
                            WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified THEN 'https://dpg-media-staging.b-cdn.net/'::text || substr(m.storage_ref, length('bunny:dpg-media-staging:'::text) + 1)
                            WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%'::text THEN m.url
                            ELSE NULL::text
                        END AS url,
                        CASE
                            WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified THEN 'delivered'::text
                            WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%'::text THEN 'live_cdn'::text
                            ELSE NULL::text
                        END AS state
                   FROM dpg_catalog.media m
                  WHERE (m.status = ANY (ARRAY['selected'::text, 'candidate'::text])) AND (m.role = ANY (ARRAY['photo'::text, 'option'::text])) AND (COALESCE(m.kind, 'photo'::text) = ANY (ARRAY['photo'::text, 'detail'::text, 'listing_derivative'::text])) AND (m.sku_id = e.sku_id OR m.product_id = e.product_id AND m.sku_id IS NULL)) d
          WHERE d.url IS NOT NULL AND (d.status = 'selected'::text OR d.state = 'live_cdn'::text)
          ORDER BY (d.status = 'selected'::text) DESC, (d.kind = 'listing_derivative'::text AND d.hero_grade IS NOT NULL) DESC, (d.selection_reason ~ '^legacy:[0-9]+:000$'::text) DESC, (d.sku_id IS NOT NULL) DESC, (d.source = 'manufacturer_site'::text) DESC, d.id
         LIMIT 1) img ON true
  WHERE e.can_list;
GRANT SELECT ON TABLE dpg_catalog."public_option" TO "dpg_catalog_rw";
GRANT SELECT ON TABLE dpg_catalog."public_option" TO "dpg_catalog_ro";
CREATE VIEW dpg_catalog."public_card" WITH (security_barrier=true) AS
SELECT product_id,
    brand,
    market,
    product_key,
    name,
    official_title,
    type48,
    count(*)::integer AS option_count,
    count(*) FILTER (WHERE priced)::integer AS priced_option_count,
    min(price) AS price_min,
    max(price) AS price_max,
    bool_or(can_buy) AS can_buy,
    bool_or(can_quote) AS can_quote,
    bool_or(can_index) AS can_index,
    (array_agg(image_url ORDER BY (image_state = 'delivered'::text) DESC, price, is_option, sku_id) FILTER (WHERE image_url IS NOT NULL))[1] AS image_url,
    COALESCE((array_agg(image_state ORDER BY (image_state = 'delivered'::text) DESC, price, is_option, sku_id) FILTER (WHERE image_url IS NOT NULL))[1], 'missing'::text) AS image_state,
    (array_agg(sku_id ORDER BY (image_state = 'delivered'::text) DESC, price, is_option, sku_id) FILTER (WHERE image_url IS NOT NULL))[1] AS image_sku_id
   FROM dpg_catalog.public_option o
  GROUP BY product_id, brand, market, product_key, name, official_title, type48;
GRANT SELECT ON TABLE dpg_catalog."public_card" TO "dpg_catalog_rw";
GRANT SELECT ON TABLE dpg_catalog."public_card" TO "dpg_catalog_ro";
CREATE VIEW dpg_catalog."public_code_lookup" WITH (security_barrier=true) AS
SELECT k.brand,
    k.market,
    k.code_key,
    k.raw_code,
    k.role AS code_role,
    o.sku_id,
    o.product_id,
    o.mfr_code,
    o.option_label,
    o.name,
    o.price,
    o.priced,
    o.can_buy,
    o.can_quote
   FROM dpg_catalog.code k
     JOIN dpg_catalog.public_option o ON o.sku_id = k.sku_id;
GRANT SELECT ON TABLE dpg_catalog."public_code_lookup" TO "dpg_catalog_rw";
GRANT SELECT ON TABLE dpg_catalog."public_code_lookup" TO "dpg_catalog_ro";
CREATE VIEW dpg_catalog."public_display_option" WITH (security_barrier=true) AS
SELECT r.sku_id,
    r.product_id,
    r.brand,
    r.market,
    r.mfr_code,
    r.option_label,
    r.is_option,
    r.product_key,
    COALESCE(r.type48, ''::text) AS type48,
    COALESCE(p.display_name, p.official_title) AS name,
    p.official_title,
    NULL::numeric AS price,
    NULL::numeric AS list_price,
    NULL::numeric AS sale_price,
    NULL::text AS price_basis,
    false AS priced,
    false AS can_buy,
    false AS can_quote,
    false AS can_index,
    false AS via_exception,
    img.url AS image_url,
    COALESCE(img.state, 'missing'::text) AS image_state,
    upper(regexp_replace(r.mfr_code, '[[:space:]]'::text, ''::text, 'g'::text)) AS code_key
   FROM dpg_catalog.sku_readiness r
     JOIN dpg_catalog.product p ON p.id = r.product_id
     LEFT JOIN LATERAL ( SELECT d.url,
            d.state
           FROM ( SELECT m.id,
                    m.status,
                    m.kind,
                    m.hero_grade,
                    m.sku_id,
                    m.source,
                    m.selection_reason,
                        CASE
                            WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified THEN 'https://dpg-media-staging.b-cdn.net/'::text || substr(m.storage_ref, length('bunny:dpg-media-staging:'::text) + 1)
                            WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%'::text THEN m.url
                            ELSE NULL::text
                        END AS url,
                        CASE
                            WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%'::text AND m.verified THEN 'delivered'::text
                            WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%'::text THEN 'live_cdn'::text
                            ELSE NULL::text
                        END AS state
                   FROM dpg_catalog.media m
                  WHERE (m.status = ANY (ARRAY['selected'::text, 'candidate'::text])) AND (m.role = ANY (ARRAY['photo'::text, 'option'::text])) AND (COALESCE(m.kind, 'photo'::text) = ANY (ARRAY['photo'::text, 'detail'::text, 'listing_derivative'::text])) AND (m.sku_id = r.sku_id OR m.product_id = r.product_id AND m.sku_id IS NULL)) d
          WHERE d.url IS NOT NULL AND (d.status = 'selected'::text OR d.state = 'live_cdn'::text)
          ORDER BY (d.status = 'selected'::text) DESC, (d.selection_reason ~ '^legacy:[0-9]+:000$'::text) DESC, (d.sku_id IS NOT NULL) DESC, d.id
         LIMIT 1) img ON true
  WHERE r.market = 'VN'::text AND (r.brand = ANY (ARRAY['TOTO'::text, 'INAX'::text])) AND NOT (EXISTS ( SELECT 1
           FROM dpg_catalog.sku_eligibility e
          WHERE e.sku_id = r.sku_id AND e.can_list)) AND r.name_ok AND ((r.kind = ANY (ARRAY['item'::text, 'set'::text, 'kitchen_out_of_scope'::text])) OR r.kind = 'part'::text AND r.type48 ~~ 'T10.%'::text) AND p.source_document_id IS NOT NULL AND NOT (EXISTS ( SELECT 1
           FROM dpg_catalog.attribute_value v
          WHERE v.state = 'conflict'::text AND (v.sku_id = r.sku_id OR v.product_id = r.product_id))) AND (EXISTS ( SELECT 1
           FROM dpg_catalog.legacy_link l
          WHERE l.sku_id = r.sku_id AND (l.match = ANY (ARRAY['exact'::text, 'adapter_rule'::text])))) AND NOT (EXISTS ( SELECT 1
           FROM dpg_catalog.code_conflict cc
          WHERE cc.brand = r.brand AND cc.market = r.market AND cc.state = 'open'::text AND cc.code_key = upper(regexp_replace(r.mfr_code, '[[:space:]]'::text, ''::text, 'g'::text))));
CREATE VIEW dpg_catalog."public_option_attribute" AS
SELECT o.sku_id,
    a.attribute_key,
    d.label_vi,
    d.value_type,
    d.unit,
    d.display_order,
    d.filterable,
        CASE
            WHEN d.value_type = 'enum'::text THEN ( SELECT ev.value ->> 'label_vi'::text
               FROM jsonb_array_elements(d.enum_values) ev(value)
              WHERE (ev.value ->> 'value'::text) = a.value_text
             LIMIT 1)
            WHEN a.value_num IS NOT NULL THEN TRIM(BOTH FROM to_char(a.value_num, 'FM999999990.###'::text)) || COALESCE(' '::text || COALESCE(a.value_unit, d.unit), ''::text)
            ELSE a.value_text
        END AS value_label,
    a.value_json
   FROM dpg_catalog.public_option o
     JOIN dpg_catalog.attribute_effective a ON a.sku_id = o.sku_id OR a.sku_id IS NULL AND a.product_id = o.product_id
     JOIN dpg_catalog.attribute_def d ON d.key = a.attribute_key
  WHERE a.state = 'known'::text;
CREATE VIEW dpg_catalog."public_option_media" AS
SELECT o.sku_id,
    m.id AS media_id,
    m.url,
    m.role,
    m.rights,
    m.kind,
    m.width,
    m.height
   FROM dpg_catalog.public_option o
     JOIN dpg_catalog.media m ON m.sku_id = o.sku_id OR m.sku_id IS NULL AND m.product_id = o.product_id
  WHERE m.status = 'selected'::text AND (m.role = ANY (ARRAY['photo'::text, 'option'::text, 'technical'::text])) AND m.url ~ '^https://'::text;
CREATE VIEW dpg_catalog."public_option_voucher" AS
SELECT v.sku_id,
    v.amount_vnd,
    v.stacking,
    v.applies_to,
    v.conditions,
    v.as_of
   FROM dpg_catalog.voucher v
     JOIN dpg_catalog.public_option o ON o.sku_id = v.sku_id AND o.can_buy AND o.price > 0::numeric
  WHERE v.state = 'valid'::text AND v.price_status = 'PRICE_VERIFIED'::text AND v.amount_vnd > 0 AND v.amount_vnd::numeric < o.price;
CREATE VIEW dpg_catalog."public_product_content" AS
SELECT c.product_id,
    c.short_description,
    c.long_description,
    c.highlights
   FROM dpg_catalog.content c
     JOIN dpg_catalog.public_card p ON p.product_id = c.product_id
  WHERE c.status = 'approved'::text AND c.locale = 'vi'::text;
CREATE OR REPLACE FUNCTION dpg_catalog.legacy_commercial_segment(seg text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT seg ~* ('(mức giá|giá (lẻ|sỉ|rẻ|tốt|hấp dẫn|cạnh tranh|ưu đãi|bán|niêm yết|tham khảo|chỉ từ)|\*?giá không bao gồm|báo giá|chiết khấu|khuyến m[ãạ]i|giảm giá|ưu đãi|hậu mãi|quà tặng|trả góp|miễn phí|giao hàng|vận chuyển|'
              || 'mua ngay|đặt mua|bán chạy|showroom|hita\M|đồng phú gia|đông phú gia|dongphugia|hotline|zalo|liên hệ ngay|https?://|www\.|'
              || 'tận nơi|lịch hẹn|nhận lắp đặt|đại lý cấp|chúng tôi|'
              || '0[0-9]{2,3}[ .]?[0-9]{3}[ .]?[0-9]{3,4}|[0-9][0-9.,]* ?(đ|₫|vnđ|vnd)\M)')
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."legacy_commercial_segment"(seg text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_code_matches(p_code text)
 RETURNS TABLE(sku_id bigint, product_id bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT DISTINCT o.sku_id, o.product_id FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY (ARRAY(SELECT k.sku_id FROM dpg_catalog.code k WHERE k.market = 'VN' AND k.code_key = p_code))
  ORDER BY o.sku_id LIMIT 12
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_code_matches"(p_code text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_code_matches"(p_code text) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_display(p_code text, p_skus bigint[] DEFAULT NULL::bigint[])
 RETURNS TABLE(sku_id bigint, product_id bigint, brand text, market text, mfr_code text, option_label text, type48 text, name text, image_url text, image_state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
SELECT d.sku_id, d.product_id, d.brand, d.market, d.mfr_code, d.option_label, d.type48, d.name, d.image_url, d.image_state
FROM dpg_catalog.public_display_option d
WHERE (p_code IS NOT NULL AND d.code_key = p_code) OR d.sku_id = ANY(coalesce(p_skus[1:100], '{}'::bigint[]))
ORDER BY d.mfr_code, d.sku_id LIMIT 100
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_display"(p_code text, p_skus bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_display"(p_code text, p_skus bigint[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_documents(p_sku_ids bigint[])
 RETURNS TABLE(sku_id bigint, title text, url text, doc_type text, sort_order integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT x.sku_id, x.title, x.url, x.doc_type, x.sort_order FROM (
    SELECT DISTINCT ON (l.sku_id, d.url) l.sku_id, d.title, d.url, d.doc_type, d.sort_order, d.legacy_product_id, d.legacy_document_id
    FROM dpg_catalog.legacy_link l
    JOIN dpg_catalog.legacy_document d ON d.legacy_product_id = l.legacy_product_id AND d.state = 'public'
    WHERE l.sku_id = ANY (p_sku_ids[1:20]) AND l.match = 'exact'
      AND (EXISTS (SELECT 1 FROM dpg_catalog.public_option o WHERE o.sku_id = l.sku_id)
        OR EXISTS (SELECT 1 FROM dpg_catalog.public_display_option g WHERE g.sku_id = l.sku_id))
    ORDER BY l.sku_id, d.url, d.sort_order, d.legacy_document_id
  ) x
  ORDER BY x.sku_id, x.legacy_product_id, x.sort_order, x.legacy_document_id
  LIMIT 300
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_documents"(p_sku_ids bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_documents"(p_sku_ids bigint[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_facets(types text[])
 RETURNS TABLE(sku_id bigint, type48 text, attribute_key text, label_vi text, value_type text, unit text, value text, value_label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH eligible AS MATERIALIZED (
  SELECT sku_id, product_id, type48 FROM dpg_catalog.sku_eligibility
  WHERE type48 = ANY(types) AND can_list AND market = 'VN'
), definitions AS MATERIALIZED (
  SELECT r.type48, d.key, d.scope, d.label_vi, d.value_type, d.unit, d.enum_values
  FROM dpg_catalog.attribute_required r
  JOIN dpg_catalog.attribute_def d ON d.key = r.attribute_key
  WHERE r.type48 = ANY(types) AND d.filterable AND d.value_type IN ('number', 'enum')
)
SELECT e.sku_id, e.type48, d.key AS attribute_key, d.label_vi, d.value_type, d.unit,
       CASE WHEN d.value_type = 'number' THEN a.value_num::text ELSE a.value_text END AS value,
       CASE WHEN d.value_type = 'number' THEN a.value_num::text ELSE choice.label_vi END AS value_label
FROM eligible e
JOIN definitions d USING (type48)
JOIN LATERAL (
  SELECT v.* FROM (
    SELECT id, source, state, value_text, value_num, value_unit
    FROM dpg_catalog.attribute_value
    WHERE d.scope = 'sku' AND sku_id = e.sku_id AND attribute_key = d.key
    UNION ALL
    SELECT id, source, state, value_text, value_num, value_unit
    FROM dpg_catalog.attribute_value
    WHERE d.scope = 'card' AND product_id = e.product_id AND attribute_key = d.key
  ) v
  ORDER BY (v.state = 'unknown'),
    CASE v.source WHEN 'official_pdf' THEN 1 WHEN 'official_page' THEN 2 WHEN 'editorial_verified' THEN 3 ELSE 4 END, v.id
  LIMIT 1
) a ON a.state = 'known'
LEFT JOIN LATERAL (
  SELECT item->>'label_vi' AS label_vi
  FROM jsonb_array_elements(d.enum_values) item
  WHERE item->>'value' = a.value_text
  LIMIT 1
) choice ON d.value_type = 'enum'
WHERE (d.value_type = 'number' AND a.value_num IS NOT NULL AND a.value_unit IS NOT DISTINCT FROM d.unit)
   OR (d.value_type = 'enum' AND choice.label_vi IS NOT NULL);
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_facets"(types text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_facets"(types text[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_legacy_redirect(slugs text[])
 RETURNS TABLE(legacy_slug text, mfr_code text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
SELECT l.legacy_slug, coalesce(o.mfr_code, d.mfr_code),
       CASE WHEN o.sku_id IS NOT NULL OR d.sku_id IS NOT NULL THEN 'public' WHEN s.status = 'archived' THEN 'retired' ELSE 'held' END
FROM dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
LEFT JOIN dpg_catalog.public_option o ON o.sku_id = l.sku_id AND o.market = 'VN'
LEFT JOIN dpg_catalog.public_display_option d ON d.sku_id = l.sku_id
WHERE l.legacy_slug = ANY(slugs[1:200]) AND l.match IN ('exact', 'adapter_rule')
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_legacy_redirect"(slugs text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_legacy_redirect"(slugs text[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_option_extras(sku_ids bigint[])
 RETURNS TABLE(sku_id bigint, kind text, key text, label text, value text, value_type text, unit text, display_order integer, url text, role text, rights text, width integer, height integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH po AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.price, o.can_buy FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(sku_ids[1:100]) AND o.market = 'VN'
  UNION ALL
  SELECT d.sku_id, d.product_id, NULL::numeric, false FROM dpg_catalog.public_display_option d
  WHERE d.sku_id = ANY(sku_ids[1:100])
)
SELECT v.sku_id, 'voucher', 'voucher', v.stacking, v.amount_vnd::text, v.applies_to, 'VND', 0, NULL, NULL, NULL, NULL::int, NULL::int
FROM po JOIN dpg_catalog.voucher v ON v.sku_id = po.sku_id
WHERE po.can_buy AND po.price > 0 AND v.state = 'valid' AND v.price_status = 'PRICE_VERIFIED' AND v.amount_vnd > 0 AND v.amount_vnd < po.price
UNION ALL
SELECT po.sku_id, 'attribute', a.attribute_key, d.label_vi,
       coalesce(CASE WHEN d.value_type = 'enum' THEN (SELECT ev->>'label_vi' FROM jsonb_array_elements(d.enum_values) ev WHERE ev->>'value' = a.value_text LIMIT 1)
                     WHEN a.value_num IS NOT NULL THEN trim(to_char(a.value_num, 'FM999999990.###')) || coalesce(' ' || coalesce(a.value_unit, d.unit), '')
                     ELSE a.value_text END, a.value_json::text),
       d.value_type, d.unit, d.display_order, NULL, NULL, NULL, NULL, NULL
FROM po JOIN dpg_catalog.attribute_effective a ON (a.sku_id = po.sku_id OR (a.sku_id IS NULL AND a.product_id = po.product_id))
JOIN dpg_catalog.attribute_def d ON d.key = a.attribute_key
WHERE a.state = 'known'
UNION ALL
SELECT po.sku_id, 'media', m.kind, NULL, NULL, NULL, NULL,
       CASE WHEN m.selection_reason ~ '^legacy:[0-9]+:[0-9]{3}$' THEN split_part(m.selection_reason, ':', 3)::int END,
       m.url, m.role, m.rights, m.width, m.height
FROM po JOIN dpg_catalog.media m ON (m.sku_id = po.sku_id OR (m.sku_id IS NULL AND m.product_id = po.product_id))
WHERE m.status = 'selected' AND m.role IN ('photo', 'option', 'technical') AND m.url ~ '^https://'
UNION ALL
SELECT po.sku_id, 'content', 'content', c.short_description, c.long_description, 'approved', NULL, NULL, NULL, NULL, c.highlights::text, NULL, NULL
FROM po JOIN dpg_catalog.content c ON c.product_id = po.product_id
WHERE c.status = 'approved' AND c.locale = 'vi'
UNION ALL
-- Legacy fallback: only when the product has no approved content (value_type marks the source for the UI).
SELECT po.sku_id, 'content', 'content', NULL, l.body, 'legacy', NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM po JOIN dpg_catalog.legacy_content_public l ON l.product_id = po.product_id
WHERE NOT EXISTS (SELECT 1 FROM dpg_catalog.content c WHERE c.product_id = po.product_id AND c.status = 'approved' AND c.locale = 'vi')
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_option_extras"(sku_ids bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_option_extras"(sku_ids bigint[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_sale_skus(types text[] DEFAULT NULL::text[])
 RETURNS TABLE(sku_id bigint, product_id bigint, type48 text, price numeric, list_price numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH p AS MATERIALIZED (
  SELECT pr.sku_id FROM dpg_catalog.price pr WHERE pr.status = 'valid' AND pr.price > 0 AND pr.list_price > pr.price
), o AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.type48, o.price, o.list_price FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM p)) AND o.market = 'VN' AND o.can_buy AND o.price > 0 AND o.list_price > o.price
)
SELECT o.sku_id, o.product_id, o.type48, o.price, o.list_price FROM o WHERE types IS NULL OR o.type48 = ANY(types)
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_sale_skus"(types text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_sale_skus"(types text[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_sitemap()
 RETURNS TABLE(product_id bigint, mfr_code text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
SELECT DISTINCT ON (o.product_id) o.product_id, o.mfr_code
FROM dpg_catalog.public_option o WHERE o.market = 'VN' AND o.can_index
ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_sitemap"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_sitemap"() TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_variants(sku_ids bigint[])
 RETURNS TABLE(sku_id bigint, sibling_sku_id bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH inp AS (SELECT DISTINCT unnest(sku_ids) AS s),
rel AS MATERIALIZED (
  SELECT r.from_sku_id AS a, r.to_sku_id AS b FROM dpg_catalog.relation r
  WHERE r.kind = 'configuration_of' AND r.state = 'verified' AND r.from_sku_id IS NOT NULL AND r.to_sku_id IS NOT NULL
), anc AS (
  SELECT i.s, coalesce((SELECT r.b FROM rel r WHERE r.a = i.s LIMIT 1), i.s) AS anchor FROM inp i
), sib AS (
  SELECT s, anchor AS sibling FROM anc
  UNION SELECT anc.s, r.a FROM anc JOIN rel r ON r.b = anc.anchor
)
SELECT sib.s, sib.sibling FROM sib
WHERE EXISTS (SELECT 1 FROM dpg_catalog.public_option o WHERE o.sku_id = sib.sibling AND o.market = 'VN')
   OR EXISTS (SELECT 1 FROM dpg_catalog.public_display_option d WHERE d.sku_id = sib.sibling)
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_variants"(sku_ids bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_variants"(sku_ids bigint[]) TO "dpg_catalog_ro";
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_voucher_skus(types text[] DEFAULT NULL::text[])
 RETURNS TABLE(sku_id bigint, product_id bigint, type48 text, amount_vnd bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH v AS MATERIALIZED (
  SELECT v.sku_id, v.amount_vnd FROM dpg_catalog.voucher v
  WHERE v.state = 'valid' AND v.price_status = 'PRICE_VERIFIED' AND v.amount_vnd > 0
), o AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.type48, o.price FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM v)) AND o.market = 'VN' AND o.can_buy AND o.price > 0
)
SELECT o.sku_id, o.product_id, o.type48, v.amount_vnd
FROM o JOIN v ON v.sku_id = o.sku_id
WHERE v.amount_vnd < o.price AND (types IS NULL OR o.type48 = ANY(types))
$function$;
REVOKE ALL ON FUNCTION dpg_catalog."read_public_voucher_skus"(types text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog."read_public_voucher_skus"(types text[]) TO "dpg_catalog_ro";
$b$;
END $tm$;
