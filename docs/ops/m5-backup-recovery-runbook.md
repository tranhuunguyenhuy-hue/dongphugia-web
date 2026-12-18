# Production backup and recovery runbook (M5)

## What the scheduled backup contains
- `m4-production-backup.yml`, daily 19:41 UTC (02:41 Vietnam): `pg_dump --format=custom` of the reviewed scope in
  `scripts/backup/backup-scope.json`. Scope v2 (DPG-42) = `dpg_app`, `dpg_control`, `dpg_commerce` (orders, quotes, events). Bundles
  made before DPG-42 have no `scope.json`: they are **scope v1 = `dpg_app` + `dpg_control` only, `dpg_commerce` NOT covered**,
  and every restore of them prints `coverage=limited`.
  Data, schema, RLS enable/force flags, policies, GRANTs, default privileges and ownership are in the archive. Age-encrypted to
  the repository recipient; `SHA256SUMS`, `scope.json`, row counts, the schema/ACL/definition manifest (`objects.txt`),
  ownership (`owners.txt`), the per-object security inventory (`security.txt`: table/column/function/schema/default ACL with
  grantor and grant option, RLS enable/force, column defaults, sequence and view definitions, extensions) and the referenced
  roles with attributes and memberships (`roles.txt`) travel with it. Per-table content digests are encrypted too
  (`content.txt.age`). Everything, including `pg_dump --snapshot`, reads one exported snapshot
  (`scripts/backup/m4-backup-dump.sh`); after the dump the schema set is re-checked live and the archive's TABLE DATA
  inventory must equal the row-count inventory. Sequence values are non-transactional; the restore proves every owned
  sequence's next value is safe (above its restored column maximum) instead; descending/cycling sequences fail as unsupported.
- Before any dump the probe fails closed (`scripts/backup/m4-scope-preflight.sh`) if a `dpg_*` schema with tables is not in the
  scope or explicitly excluded (a future `dpg_core` must be added to `backup-scope.json` before its first row; the only exclusion
  is `dpg_release`, the #511 release-plan ledger, which holds no customer or catalogue data), or unless the connection is exactly
  `dpg_backup_reader` with the 001 attributes and no memberships, can read the whole scope, and has no write, CREATE,
  sequence USAGE/UPDATE, grant-option or SECURITY DEFINER EXECUTE path. There is **no owner-credential PASS** for scope v2.
  Retention is 14 days (GitHub artifact). For a copy that outlives retention, download the encrypted artifact and keep it
  offline: it is useless without the age private key.
- Every run restores into a scratch PostgreSQL (`scripts/backup/m4-restore-rehearsal.sh`, usable for any bundle directory;
  labelled container, no network). For v2 the single gate is one **ownership-preserving** restore into database `restored`:
  roles are bootstrapped from `roles.txt` (attributes, memberships, role-level settings), scratch platform prerequisites
  (`scripts/backup/scratch-platform-prereqs.sql`) are applied first, then `pg_restore --exit-on-error`. The gate
  (`scripts/backup/m5-restore-gate.mjs`) hard-fails on any restore error or on any difference in row counts, content digests,
  schema objects, definitions, ACLs, ownership/SECURITY DEFINER, the security inventory or roles. It prints only fixed error
  classes and object labels, never values. An unreviewed or tampered `scope.json` fails the restore.
- **Role recovery (what `roles.txt` covers).** Required set = roles the scope references (owners, ACL grantees/grantors, policy and
  default-ACL roles) + the reviewed runtime roles in `backup-scope.json` (v2: `dpg_order_intake_login`) + the closure of both over
  memberships in either direction restricted to this project's `dpg_*` roles, so a login that is only a *member* of a group role
  (the intake login in `dpg_commerce_intake`, provisioned by `scripts/m6/production-sql-apply.mjs provisionIntake`) is included even
  though it is not an ACL grantee. Recorded per role: attributes (LOGIN, INHERIT, CREATEROLE, BYPASSRLS, connection limit, ...),
  memberships with ADMIN/INHERIT/SET, and global role settings (`statement_timeout`, `idle_in_transaction_session_timeout`, ...).
  The restore refuses a bundle that does not record each reviewed runtime role, records it inconsistently, or whose login/membership
  policy differs from the reviewed one (login, NOINHERIT, member of `dpg_commerce_intake` with SET and without INHERIT/ADMIN, no
  CREATEROLE/BYPASSRLS/SUPERUSER); a role recorded `absent` must leave no trace. After the restore the real login -> group path is
  exercised (direct table read and EXECUTE without `SET ROLE` are denied with SQLSTATE 42501, `SET ROLE dpg_commerce_intake` works,
  the owner role is unreachable). **Passwords are never backed up**: a login recovered from a bundle has no usable password and is
  re-provisioned through the existing approved provisioning (new password + Hyperdrive). **Not covered (documented platform
  prerequisites, to be verified separately):** roles outside `dpg_*` (`postgres`, `authenticator`, `supabase_*`, `anon`,
  `authenticated`, `service_role`) and their memberships, per-database role settings, Hyperdrive/Cloudflare configuration, and
  any `dpg_*` login that is neither an ACL role, a reviewed runtime role nor linked to one by membership.
  Extensions: the only `create extension` statements in this repository are `pgcrypto`, `uuid-ossp` and `plpgsql` (migrations); the
  restore reads the extensions recorded in `security.txt` and installs them from the pinned image's contrib set, so an extension the
  image does not ship fails the rehearsal (`extension_unavailable_*`). The Production extension list itself is UNKNOWN until the
  read-only precheck.
- **Provider-controlled role edges (`platform_edge`).** Supabase records `postgres`'s membership in an application role as separate
  rows per grantor: the implicit creator grant by `supabase_admin` (ADMIN only; SET/INHERIT false) plus a later grant by `postgres`
  (INHERIT+SET for `dpg_admin_api`, `dpg_migration`, `dpg_readonly`, `dpg_runtime`; all false for `dpg_direct_read`,
  `dpg_direct_import`). A restore runs under a different bootstrap superuser, so replaying them would collapse the rows and
  could not reproduce the grantors. They are therefore exported as `platform_edge <group> <member> grantor= admin= inherit= set=`
  (every grantor row, evidence only), **never replayed**, and verified against the reviewed shapes in
  `backup-scope.json` (`supabase_admin` ADMIN-only; `postgres` INHERIT+SET; `postgres` all-false; and, only for the Supabase API
  roles `anon`/`authenticated`/`authenticator`/`service_role`, `supabase_admin` with every option). Any other shape - for example
  `postgres` holding ADMIN through its own grant - fails the restore (`platform_edge_unreviewed`) instead of being collapsed into an
  elevated edge. Two rows for the same pair between non-provider roles are `member_conflict` and fail closed. Whether Production
  still has exactly these edges is a platform prerequisite confirmed by the read-only precheck, not by the bundle. **Validating each
  recorded shape does not prove that no provider edge is missing**: completeness against the provider's grant inventory is checked by
  the separately authorized read-only revalidation before the operational GO package, never inferred from the bundle.
- **Role settings are allowlisted before they reach plaintext metadata.** Only these names, with values matching the reviewed
  pattern in `backup-scope.json`, are written to `roles.txt`: `statement_timeout`, `lock_timeout`,
  `idle_in_transaction_session_timeout` (duration), `default_transaction_read_only` and `row_security` (boolean `on|off|true|false`,
  exported as-is, never altered), `application_name` (`dpg-migration`, `dpg-runtime`, `dpg-readonly`) and `search_path` (only the
  reviewed schema tokens `pg_catalog`, `dpg_app`, `dpg_control`, `dpg_commerce`, `public`, `auth`, `extensions`, `pg_temp` and the
  literal quoted `"$user"`, so an arbitrary token-shaped string cannot pass into plaintext). The filter is applied in the SQL itself, so
  an unreviewed setting never leaves the database; it is reported as `rolesetting_rejected <role> <name> name_unreviewed|value_rejected`
  (name only, never the value) and fails the backup before encryption and upload. The restore re-validates the file before it
  creates any role. Adding a setting needs a reviewed change to the contract. Per-database role settings are not exported.
- Every raw tool log and decrypted/derived digest file in the rehearsal workspace (`restore.log`, `bootstrap.err`, `prereq.err`,
  `restored-content.txt`, `content.txt`, `production.dump`, `seq-safety.txt`, `toc.txt`) is shredded on every exit path, success
  or failure; failures print only a fixed reason class. The backup job uploads the artifact only after the dump step succeeds; the
  rehearsal job uploads nothing.
- The scratch platform stubs (`auth` schema, `auth.uid()/role()/jwt()`) and bootstrapped roles exist **only** in the
  rehearsal. Never create them in a real Supabase project, which already provides `auth`.
- **M6 caveat:** the M6 release gate recognises a backup run by job and step name, so it also accepts a scope-v1 run. Until
  DPG-42 is rolled out and a scope-v2 run is independently verified, a v1 bundle is **not** commerce recovery evidence: any
  release that depends on `dpg_commerce` recovery must cite an approved scope-v2 run (`scope_version=2`, `coverage=full`).

## Credential
- Target state: `dpg_backup_reader`, created by `supabase/m5-production/001_backup_reader_role.sql`. It has LOGIN and
  BYPASSRLS (required because of FORCE RLS), USAGE and SELECT only on `dpg_app`/`dpg_control` tables, views and sequences,
  connection limit 2, `default_transaction_read_only = on`, no memberships and no write privileges. Each rehearsal proves
  that this exact file can dump everything and cannot write, and that it fails without BYPASSRLS.
- Scope v2 also needs the reader to read `dpg_commerce` (USAGE + SELECT on its tables/sequences, default SELECT for
  `dpg_commerce_owner`; no DML, no sequence USAGE/UPDATE, no EXECUTE). Production receives it **only** through the reviewed
  release plan `prod-backup-commerce-scope` ([closure record](../../release/plans/prod-backup-commerce-scope/README.md); files at commit `ac2284850f59`; #597, M6 lane:
  TEST chain → `release-check` → release record → `release-apply` → readback), and **before** the scope-v2 workflow is merged,
  otherwise the scheduled backup fails closed. Rollback = that plan's SQL rollback (revert scope v2 first).
  `scripts/backup/dpg42/002_backup_reader_commerce_scope.sql` grants the same privileges inside the isolated restore scratch
  database only (reader proof); it is never run against a hosted project.
- Local proof without any hosted target: `bash scripts/backup/m4-commerce-coverage.local-test.sh` (synthetic data, throwaway key);
  digest/dump timing on production-shaped synthetic volume: `bash scripts/backup/m4-digest-perf.local-test.sh`.
- Target binding for the Production grant is enforced by the M6 lane (project ref, target contract, plan digest, GO record,
  `release-check` drift); the plan's own precheck asserts the reader's 001 attributes, ownership, the operator's ADMIN/SET on
  `dpg_commerce_owner` and an empty reader baseline in `dpg_commerce`; its forward SQL fingerprints every non-reader ACL entry and
  the memberships before and after.
- The workflow still selects `M4_BACKUP_READER_DATABASE_URL` when present, otherwise `M4_BACKUP_DATABASE_URL`; with scope v2
  the owner fallback fails at the preflight. Remove the fallback secret only after a successful reader run.

## `dpg_release` (excluded from the backup; #597)
- **Not backed up and not reconstructed by any run so far.** It holds only the #511 release-plan step ledger (plan/step ids, digests,
  SHAs, run ids, `applied`/`rolled-back`); no customer or catalogue data.
- Minimal recovery path if it is lost after a restore: (1) the next M6/TEST plan run re-creates the empty schema and table itself
  (`LEDGER_DDL` in `scripts/release/plan-sql.mjs`); (2) for each plan that was applied in that database, read the authoritative
  history from GitHub (the `release-apply`/`release-rollback` runs and the release records on the plan's issue); (3) run
  `release-check` for that plan: with an empty ledger an applied step reports `drift` (precheck false, postcheck true), which is the
  signal to reconcile; re-insert the ledger row only through a reviewed, separately approved change that cites those runs. Never
  re-apply a step to "rebuild" the ledger.

## Recovery into Production (data loss only; Owner-approved)
1. Freeze writes: set `dpg_control.target_contract.production_writes_allowed = false` and add its CHECK back.
2. Pick the artifact. Verify `sha256sum --check SHA256SUMS`, decrypt with the age identity, and check `plaintext_dump_sha256`.
3. Roles must exist before the restore. They already do in the Production project; for a new project, re-apply
   `supabase/migrations` and `supabase/m4-production/001`/`002` first so roles, grants and RLS come from the reviewed
   migrations.
4. Restore the affected tables only (`pg_restore --data-only --table=…`), or the full schemas into an empty project, as the
   project owner. Use `--no-owner`, then reassign ownership to `dpg_migration` as in the migrations.
5. Compare against the artifact's `row-counts.txt` and `objects.txt` (run `scripts/backup/m5-manifest.sql`). Then run the
   Public and Admin smokes (`public-postgres-release-smoke.mjs`, `scripts/m4/admin-smoke.mjs`) and reopen writes.

Worker rollback (`wrangler rollback <version>`) is independent and never restores data.

## R03 monthly and pre-change recovery points (#695)

The daily transaction backup and scratch restore keep their 14-day GitHub artifact.
The monthly recovery point is configured for day 2 at 01:11 ICT after activation.
Once activated, dispatch `m4-production-backup.yml` with `operation=pre-change`
from `main` before an important data change and wait for the R2 readback, isolated
restore and reader proof. Both use scope v4, including all 29 Catalogue tables,
their sequences and data relationships.
Supabase-managed schemas, the release ledger and external media retain their
separate recovery procedures.

Cloudflare R2 stores a single age-sealed recovery point per extended run in
the private Standard/APAC bucket `dongphugia-backup`. Its lifecycle expires
`r03/monthly/` and `r03/pre-change/` at 35 days, and `r03/test/` at 14 days.
The workflow validates the live privacy and lifecycle settings. It downloads
the exact run's object using a read-only credential, verifies its byte count
and SHA-256, then runs the existing decrypt, checksum and isolated restore gates.
The run log records only object identity, byte counts and cryptographic hashes.

### Capacity, permissions and activation

- The 8 GB ceiling is 8,000,000,000 bytes. Before the PUT the publisher verifies
  account bucket inventories and requires just the dedicated backup bucket. It
  refuses unknown inventories, additional buckets, truncated listings and
  incomplete multipart uploads. It adds the archive bytes to the exact object
  total and reserves the R2 metadata maximum of 8,192 bytes for each stored or
  proposed object. For the separately provisioned FedRAMP jurisdiction, the operator must
  confirm absence before permitting its unavailable response.
- `BACKUP_R2_ACCOUNT_EXCLUSIVE=true` in `runtime-backup` records operator
  confirmation of a single writer and no unobservable jurisdiction. The
  existing workflow concurrency group serializes monthly and pre-change runs.
  Run live TEST uploads only when that writer is idle. One upload uses a
  conditional single PUT and one GET for readback, with no automatic S3
  retries. The publisher refuses a reused object key. Confirm the account's
  Standard storage and operation usage fits the included free tier before
  activation or changing the schedule.
- In `runtime-backup`, provision `BACKUP_R2_ACCESS_KEY_ID` and
  `BACKUP_R2_SECRET_ACCESS_KEY` with Object Read & Write for
  `dongphugia-backup` alone. Provision `BACKUP_R2_READ_ACCESS_KEY_ID` and
  `BACKUP_R2_READ_SECRET_ACCESS_KEY` with Object Read Only for the same bucket.
  `BACKUP_R2_METADATA_TOKEN` uses account-scoped Workers R2 Storage Metadata
  Read for bucket inventory, settings, public domains and lifecycle. Verify
  that permission against those endpoints before activation.
- Activate `EXTENDED_PRODUCTION_BACKUP_ENABLED` only after the protected
  `prod-backup-catalogue` grant, successful live R2 TEST upload/readback and
  isolated restore, and confirmation of the key custodian. Add the `11 18 1 * *`
  schedule as part of the separately approved Production activation. Keep Catalogue
  writes closed until the exact Production recovery point can be retrieved,
  decrypted and restored. The recovery key remains separate from object access.

### TEST and recovery evidence

For R03 Staging, the release scope includes the Catalogue reader SQL plan.
After the PM merges R03, use the exact `main` SHA and the digest from
`node scripts/release/plan.mjs digest prod-backup-catalogue`. Use the protected
`m3-admin-api-deploy.yml` TEST `release-check` and `release-apply` lanes for
`grant-catalogue-read`. The `publish-m3` gate requires applied TEST evidence
for this step before it can publish `combined-worker`. Follow the existing
Staging lock and smoke checks before handing the slot to R04.

Use the manual **Backup Integration Test** workflow
(`existing-backup-source-validation.yml`) on `release/r03`. Pass the exact
commit SHA as `expected_sha`. Confirm `BACKUP_R2_ACCOUNT_EXCLUSIVE=true` for
the approved R2 account. The preflight rejects a mismatched SHA before
requesting environment access. Owner authorization for this TEST allows
dispatch without Required reviewers. Schedule it outside the daily backup
window because both jobs share the backup concurrency group.

A fresh age key and a synthetic PostgreSQL fixture are created on an isolated
runner. The job uses the bucket writer and metadata credentials to publish
only to `r03/test/` and the separate reader credential to read back and verify
the exact bytes and SHA-256. It then restores PostgreSQL without networking and
checks 29 Catalogue tables, 36 validated foreign keys, and the edited
product–SKU relationship. The TEST key is discarded after the run.

For a secure local acceptance session, the same R2 helper accepts a sealed
synthetic fixture as follows.

With bucket-scoped credentials and a throwaway age identity, run
`node scripts/backup/r2-recovery-point.mjs publish r03/test/<unique-numeric-id>.tar.age <sealed-file>`.
Use the same key, and the printed byte count and SHA-256, with
`node scripts/backup/r2-recovery-point.mjs retrieve <key> <output> <bytes> <sha256>`.
Decrypt the verified file into private scratch storage and pass the extracted
directory to `m4-restore-rehearsal.sh`. Check the 29 Catalogue tables, content
and representative foreign-key relationships. Record the run, SHA, bytes,
object key, checksum and measured restore time on #695. Keep credentials and
key material in the approved secret store.
