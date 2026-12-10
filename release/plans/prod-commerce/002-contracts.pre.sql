select to_regprocedure('dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text)') is not null
  and to_regprocedure('dpg_txn.admin_environment()') is null
  and to_regprocedure('dpg_txn.environment()') is null
  and not exists (select 1 from pg_attribute where attrelid = to_regclass('dpg_txn.payment_instruction') and attname = 'order_revision' and not attisdropped)
  and (select count(*) = 7 from (values
    ('dpg_txn.trg_instruction_state()', '69e678035d18d17b457aa9f4d374133a'),
    ('dpg_txn.admin_order_get(text)', 'e412a43b92a24f01f1ad90c307a1db19'),
    ('dpg_txn.admin_order_set_status(text,text,integer,text)', '6b0bdf5fe7b5a9ea898d306cf679e01e'),
    ('dpg_txn.admin_change_resolve(text,text,text,text,jsonb,integer,text)', 'a3e420211f7c07faf0fe7a4ff1707be2'),
    ('dpg_txn.admin_rfq_issue_version(text,jsonb,bigint,text,bigint,timestamptz,text,integer,text)', 'a2f43e6aaa37c07b2dcfc7a0f2363281'),
    ('dpg_txn.admin_order_issue_instruction(text,integer,text)', '3c7c22ce3feb97b5966fe04854c0c5dd'),
    ('dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text)', 'e01ea027e5155818bf7c95f47472bd2d')
  ) as frozen(signature,definition)
    join pg_proc p on p.oid = to_regprocedure(frozen.signature) and md5(p.prosrc) = frozen.definition) as ok
