-- The immutable project/URL and connection identity are also verified by the protected SQL lane.
select to_regclass('dpg_catalog.public_option') is not null
  and to_regprocedure('dpg_catalog.read_public_option_extras(bigint[])') is not null
  and to_regprocedure('dpg_txn.environment()') is null
  and (
    (exists (select 1 from dpg_control.target_contract where project_name in ('dongphugia-runtime', 'dpg-release-ci')
      and hard_database_ceiling_bytes = 419430400 and pg_database_size(current_database()) + 25 * 1048576 < hard_database_ceiling_bytes)
      and to_regnamespace('dpg_txn') is null
      and not exists (select 1 from pg_roles where rolname in ('dpg_txn_intake', 'dpg_txn_staff', 'dpg_admin_api_test'))
      and exists (select 1 from pg_roles where rolname = 'dpg_admin_api' and not (rolcanlogin or rolinherit or rolsuper or rolbypassrls))
      and exists (select 1 from pg_roles where rolname = 'dpg_order_intake_login' and rolcanlogin
        and not (rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
      and (select count(*) = 1 and bool_and(r.rolname = 'dpg_commerce_intake' and m.set_option and not (m.inherit_option or m.admin_option))
        from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = to_regrole('dpg_order_intake_login')))
    or
    (exists (select 1 from dpg_control.target_contract where environment in ('preview_synthetic', 'ci_synthetic') and not production_data_allowed)
      and to_regclass('dpg_release.step_ledger') is not null
      and to_regprocedure('dpg_txn.admin_change_resolve(text,text,text,text,jsonb,integer,text)') is not null
      and to_regprocedure('dpg_txn.order_submit(bytea,text,text,jsonb)') is not null
      and exists (select 1 from pg_roles where rolname = 'dpg_admin_api_test')
      and not exists (select 1 from pg_roles where rolname = 'dpg_admin_api'))
  ) as ok
