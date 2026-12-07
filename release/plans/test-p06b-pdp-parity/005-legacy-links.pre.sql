-- Three of the 29 candidates (220, 35756, 35757) already carry a `review` link and are intentionally left untouched.
SELECT (SELECT count(*) FROM dpg_catalog.legacy_link WHERE legacy_product_id IN (220,302,303,304,305,308,309,310,311,312,313,314,315,316,317,318,319,320,322,323,324,326,327,328,329,330,35756,35757,36217) AND match IN ('exact', 'adapter_rule')) = 0 AS ok;
