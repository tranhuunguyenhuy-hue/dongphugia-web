SELECT
  (SELECT count(*) = 1 FROM pg_roles
   WHERE rolname = 'dpg_public_m3_test' AND rolcanlogin
     AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
  AND (SELECT count(*) = 1 FROM pg_roles
   WHERE rolname = 'dpg_catalog_runtime_test' AND NOT rolcanlogin AND NOT rolinherit
     AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
  AND (SELECT count(*) = 1 FROM pg_roles
   WHERE rolname = 'dpg_catalog_ro' AND NOT rolcanlogin AND NOT rolinherit
     AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_public_m3_test')
      AND granted.rolname IN ('dpg_catalog_rw', 'dpg_catalog_ro')
  )
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_public_m3_test')
      AND granted.rolname LIKE 'dpg_catalog_%'
      AND granted.rolname NOT IN ('dpg_catalog_runtime_test')
  )
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_public_m3_test')
      AND granted.rolname = 'dpg_catalog_runtime_test'
      AND NOT (m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
  )
  AND (NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_public_m3_test')
      AND granted.rolname = 'dpg_catalog_runtime_test'
  ) OR EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_public_m3_test')
      AND granted.rolname = 'dpg_catalog_runtime_test'
      AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
  ))
  AND (SELECT count(*) = 1 FROM pg_auth_members m
       JOIN pg_roles granted ON granted.oid = m.roleid
       JOIN pg_roles member ON member.oid = m.member
       WHERE granted.rolname = 'dpg_catalog_ro'
         AND member.rolname = 'dpg_catalog_runtime_test'
         AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
  AND NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles granted ON granted.oid = m.roleid
    WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'dpg_catalog_runtime_test')
      AND granted.rolname LIKE 'dpg_catalog_%'
      AND granted.rolname <> 'dpg_catalog_ro'
  ) AS ok;
