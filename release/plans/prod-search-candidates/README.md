# prod-search-candidates (#771 B+ Lean Search, R05 Production)

The Production plan of `dpg_catalog.read_public_search(text, text[], integer)`, accepted on TEST as
[`test-search-candidates`](../test-search-candidates/README.md). The function body, signature, options, ACL and comment are byte-identical. Only
`CREATE` becomes `CREATE OR REPLACE`, so this plan's TEST chain can re-apply the function over the identical TEST function. The precheck admits only
that body, by md5 `f3168b2a45d07609cddc73f5b36667e2`, plus the reviewed owner, options and result type. Any other definition is drift.

## Order (one candidate SHA, `main` unchanged for the whole release)
1. **TEST chain:** `m3-admin-api-deploy.yml` `release-apply` of `search-function` (the postcheck runs in the transaction), then `v1-fixed-preview.yml`
   `publish-m3` with this plan's id and digest (Staging smoke), then UAT (`lock-uat` or `UAT-WAIVER` with objective evidence).
2. **Production read-only preflight:** `m6-production-sql-apply.yml` `release-check`. `search-function` must be `ready`.
3. **GO record** on #771 for the exact SHA (`GO-PROD`, `PLAN prod-search-candidates <digest>`, `PREFLIGHT-RUN`, `LANE full`, `UAT …`).
4. **Production:**
   - M6 `release-apply` of `search-function`, then the runtime-role check below (read-only).
   - M4 `publish` with plan id and digest. The gate refuses the Worker step until the SQL step is applied in Production.
   - Hosted smoke.

## Recovery (code before SQL; no data is changed or deleted)
- **Worker first:** the previous Cloudflare version (recorded before publish), or `SEARCH_CANDIDATES.onProduction = false` published through the
  normal lane. The old Worker reads the views only and works with or without the function.
- **SQL only after that:** `001-search-function.rollback.sql` (`DROP FUNCTION`) via `release-rollback`. It is refused while a Worker that depends on
  it is applied (`ROLLBACK_RUNTIME_DEPENDENT`). The precheck is true again afterwards.
- **On TEST:** a rollback of either plan removes the one shared function. Deactivate Staging first.

## Runtime-role check (Production, read-only, after the SQL step)
The [TEST query](../test-search-candidates/README.md#runtime-role-verification-step-3-read-only), with the Production chain
`dpg_public_catalogue` → `dpg_catalog_runtime` → `dpg_catalog_ro`. Then compare the Supabase security advisors with the pre-apply baseline.
