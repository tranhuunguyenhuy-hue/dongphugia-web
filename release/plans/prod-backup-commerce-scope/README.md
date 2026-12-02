# Plan `prod-backup-commerce-scope` — R-B1 (#597)

Read-only backup coverage of `dpg_commerce` for the existing backup login `dpg_backup_reader`: USAGE on the schema, SELECT on its six tables and five
sequences, default SELECT for `dpg_commerce_owner`; no DML, no sequence USAGE/UPDATE, no EXECUTE, no grant option, no membership.

**Closed.** Applied once in Production through the M6 lane and read back:
- `release-check` run 46635628708, `release-apply` run 46636112033 (2026-12-01 11:24 UTC), Production ledger row `grant-commerce-scope: applied`
  at source `ac2284850f590529e1d5a33e0782a3281785b247`, plan digest `f64251da91fd1793ad7c7f5247a7e96d6f04aa3ad070b32923ff62bb15fc51b7`.
- The backup scope v2 workflow merged after the step; the scheduled reader-only backup and isolated restore passed (run 46652601609).
- Re-verified read-only on 2026-12-02 (Project CA session): all 15 postcheck conjuncts of this plan are true in Production (exactly USAGE + one SELECT per
  relation and sequence from the owner, two default-ACL SELECT entries, no write, MAINTAIN, grant-option or column path, no membership, reader attributes unchanged).

The Owner authorised closing it (2026-12-02). Following the precedent of `prod-audit-reader`, the plan files were removed from `main` so they no longer sit in
the cumulative release scope of later plans (a SQL-only plan cannot publish a Worker, so its files would otherwise block every Staging and Production
publish). They remain at commit `ac2284850f590529e1d5a33e0782a3281785b247`; the rollback SQL there is the recovery path (revert the backup scope first,
otherwise the scheduled backup fails closed).
