-- CA-DI02 #647 · 05a legacy subtype crosswalk map. READ-ONLY, Production ref bonxyxluzlxfkdetryoo (dpg_app). Output = id:type list consumed by 05.
-- Proposed crosswalk extension (NOT applied): legacy generic 'phu-kien-*' bucket + specific product_sub_type -> 48-type.
SELECT count(*) n, md5(string_agg(m,',' ORDER BY id)) d, string_agg(m, ',' ORDER BY id) m FROM (
 SELECT p.id, p.id||':'||CASE p.product_sub_type WHEN 'bat-sen' THEN 'T04.07' WHEN 'tay-sen' THEN 'T04.07' WHEN 'van-dieu-chinh' THEN 'T04.03' WHEN 'gac-sen-cut-noi' THEN 'T10.11'
  WHEN 'thanh-truot-sen' THEN 'T10.11' WHEN 'gac-sen' THEN 'T10.11' WHEN 'thanh-truot' THEN 'T10.11' WHEN 'ket-nuoc' THEN 'T10.02' WHEN 'than-ket-nuoc' THEN 'T10.02'
  WHEN 'nap-ket-nuoc' THEN 'T10.03' WHEN 'bo-xa-bon-cau' THEN 'T10.04' WHEN 'van-xa-bon-cau' THEN 'T10.04' WHEN 'than-su-cau' THEN 'T10.01' WHEN 'day-sen' THEN 'T10.10'
  WHEN 'voi-cam-ung' THEN 'T04.01' END m
 FROM dpg_app.products p JOIN dpg_app.brands b ON b.id=p.brand_id
 WHERE b.name IN ('TOTO','INAX') AND p.product_type LIKE 'phu-kien-%'
   AND p.product_sub_type IN ('bat-sen','tay-sen','van-dieu-chinh','gac-sen-cut-noi','thanh-truot-sen','gac-sen','thanh-truot','ket-nuoc','than-ket-nuoc','nap-ket-nuoc','bo-xa-bon-cau','van-xa-bon-cau','than-su-cau','day-sen','voi-cam-ung')) q;
