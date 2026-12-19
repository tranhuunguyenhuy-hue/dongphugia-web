# test-search-candidates (#771 B+ Lean Search, TEST only)

One additive read function, `dpg_catalog.read_public_search(text, text[], integer)`. The Clean Public search read stays the Search Focus
view read until a reviewed code change activates the function (`SEARCH_CANDIDATES.onTest`, TEST data only; Production data never uses it).

## Order
1. PM security PASS on the candidate SHA. Merge (flag still `false`): Staging keeps the Search Focus read, with or without the function.
2. TEST `release-apply` of step `search-function` at the exact `main` HEAD (`m3-admin-api-deploy.yml`, plan digest from `plan.mjs digest`).
   The postcheck runs in the same transaction: owner, search_path, EXECUTE only for `dpg_catalog_ro` (no other non-superuser role, inheritance
   included), no base-table SELECT, smoke reads. Any failure rolls the transaction back.
3. Runtime-role verification (read-only, TEST), below. Record the result on #771. Stop on any `false`.
4. Activation: a reviewed change sets `SEARCH_CANDIDATES.onTest = true` (TEST data only), then `publish-m3` with this plan's id + digest.
   Staging smoke as the real runtime chain (`dpg_public_m3_test` → `dpg_catalog_runtime_test` → `dpg_catalog_ro`): exact code, name, broad,
   no result, non-public codes = 0. A failure: deactivate first.
5. Rollback: deactivate (flag `false`, publish) → `001-search-function.rollback.sql` (DROP FUNCTION) → the precheck is true again.

## Runtime-role verification (step 3, read-only)
```sql
WITH f AS (SELECT to_regprocedure('dpg_catalog.read_public_search(text,text[],integer)') AS oid)
SELECT f.oid IS NOT NULL AS installed,
  has_function_privilege('dpg_catalog_ro', f.oid, 'EXECUTE') AS reader_can_execute,
  pg_has_role('dpg_public_m3_test', 'dpg_catalog_runtime_test', 'SET') AND pg_has_role('dpg_catalog_runtime_test', 'dpg_catalog_ro', 'SET') AS runtime_chain_reaches_reader,
  NOT has_function_privilege('dpg_catalog_runtime_test', f.oid, 'EXECUTE') AND NOT has_function_privilege('dpg_public_m3_test', f.oid, 'EXECUTE') AS no_direct_or_inherited_execute,
  NOT EXISTS (SELECT 1 FROM pg_roles r WHERE NOT r.rolsuper AND r.rolname NOT IN ('postgres', 'dpg_catalog_ro') AND has_function_privilege(r.oid, f.oid, 'EXECUTE')) AS no_other_role,
  NOT has_function_privilege('anon', f.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', f.oid, 'EXECUTE')
    AND NOT has_function_privilege('service_role', f.oid, 'EXECUTE') AND NOT has_function_privilege('authenticator', f.oid, 'EXECUTE') AS api_roles_denied,
  NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.code', 'SELECT') AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.product', 'SELECT')
    AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.sku', 'SELECT') AS base_tables_unreadable,
  (SELECT count(*) FROM unnest(ARRAY['0014068-WC','YTT902VV1#PFG','A-674P','YT87S7S','A858#W','DK307ARR','16-1311-VN','A361']) c, LATERAL dpg_catalog.read_public_search(c, ARRAY[lower(c)], 24) x) = 0 AS non_public_codes_return_nothing
FROM f;
```
Also run the Supabase security advisors and compare with the pre-apply baseline recorded on #771.
