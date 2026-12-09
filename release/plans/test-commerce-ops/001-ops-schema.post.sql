-- Monotonic end state: the nine new tables exist with RLS on, no grant for anyone but the owner, their guard triggers exist, and the widened constraints accept the new operations/kinds.
with rel as (select c.oid, c.relname, c.relrowsecurity, c.relacl, c.relowner from pg_class c where c.relnamespace = to_regnamespace('dpg_txn') and c.relkind = 'r' and c.relname in
  ('order_fee', 'payment_instruction', 'payment_record', 'fulfilment_event', 'quote_version', 'quote_version_line', 'quote_acceptance', 'change_request', 'order_revision'))
select (select count(*) = 9 from rel) and (select bool_and(relrowsecurity) from rel)
  and not exists (select 1 from rel where relacl is not null and exists (select 1 from aclexplode(relacl) a where a.grantee <> rel.relowner))
  and (select count(*) >= 9 from pg_trigger t where not t.tgisinternal and t.tgrelid in (select oid from rel))
  and pg_get_constraintdef((select oid from pg_constraint where conrelid = to_regclass('dpg_txn.attempt') and conname = 'attempt_operation_check')) like '%quote.accept%'
  and pg_get_constraintdef((select oid from pg_constraint where conrelid = to_regclass('dpg_txn.event') and conname = 'event_kind_check')) like '%change_consented%'
  and pg_get_constraintdef((select oid from pg_constraint where conrelid = to_regclass('dpg_txn.purchase') and conname = 'purchase_origin_check')) like '%quote%'
  and exists (select 1 from pg_attribute where attrelid = to_regclass('dpg_txn.purchase') and attname = 'discount_vnd' and not attisdropped)
  and exists (select 1 from pg_indexes where schemaname = 'dpg_txn' and indexname = 'quote_version_one_issued') as ok
