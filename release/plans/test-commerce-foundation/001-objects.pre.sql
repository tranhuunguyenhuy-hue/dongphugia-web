-- test-commerce-foundation step 1 precheck: read-only. TEST target proof (the two TEST-only M3 roles exist, the Production Public role does not), the namespace and roles are new,
-- the Catalogue projection it reads exists, and the free-tier size guard has room.
select
  (select count(*) = 2 from pg_roles where rolname in ('dpg_admin_m3_test', 'dpg_public_m3_test'))
  and not exists (select 1 from pg_roles where rolname in ('dpg_public_catalogue', 'dpg_admin_api'))
  and to_regnamespace('dpg_txn') is null
  and not exists (select 1 from pg_roles where rolname in ('dpg_txn_intake', 'dpg_txn_staff'))
  and to_regclass('dpg_catalog.public_option') is not null
  and has_database_privilege(current_user, current_database(), 'CREATE')
  and pg_database_size(current_database()) + 25 * 1048576 <= 350 * 1048576 as ok
