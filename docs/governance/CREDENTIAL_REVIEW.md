# Credential review (#535 D09): what exists, what is used, what to remove

**Decision (Owner, #535):** remove P1–P3 and the five obsolete variables once non-dependence is verified; keep the unrestricted network and the current GitHub App permissions; preserve recovery keys; revoke what is at risk of exposure. **Also executed:** the five session variables were removed from the Claude environment (applied at the next session start). `CF_ACCESS_CLIENT_ID/SECRET` were referenced only by `scripts/hita-price-audit/import-prices.mts` (retired in #717 L1; recover from 79039b1), a manual Staging tool of the completed #448 batch (now historical evidence); it fails safe with `Missing env` and any future use must supply them through a GitHub environment. GitHub secret removal runs through `credential-cleanup.yml` (static proof first, recovery keys and pointers on a deny list, re-read after delete, names-only record in the private archive). `DIRECT_VAULT_REPOSITORY` is a pointer to the encrypted checkpoint vault and is kept with the recovery keys. The environment `prod-read-audit` is removed together with `prod-read-audit.yml` after the audit role is dropped, because a workflow that names a missing environment recreates it empty.

**Finding (probe run 46403386311):** both agent Apps can create repositories in the Owner account (the probe's own negative test really created an empty repository named `dpg-should-not-exist`; the test was removed and `stray-repo-cleanup.yml` deleted that one empty repository behind strict guards; the one-off workflow was removed after use). It follows from `administration=write`; the Owner chose to keep the App permissions, so it is recorded as accepted residual risk.

Names, evidence and proposals only; no values. Evidence: GitHub environment inventory (run [46388712041](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46388712041)), a static scan of every workflow under `.github/workflows` (no `secrets: inherit`, no `toJSON(secrets)`, so a name that no workflow references cannot be read by any runnable workflow), and the Claude session environment configuration. **Executed 2026-11-30 under the Owner's approval:** all fifteen P1–P3 secrets listed below were deleted by `credential-cleanup.yml` (run [46404856331](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46404856331), each delete re-read as 404, names-only record in the private archive) and the stray repository was removed (run 46404860292). A follow-up inventory (run [46405019246](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46405019246)) confirms the recovery keys and every secret that a runnable workflow uses are intact.

## 1. Claude Code cloud environment `dongphugia-web`
Created for a one-off need (read the TOTO and INAX official sites for issue 431). Network is **unrestricted**, no network secrets, no setup script, one repository attached (`dongphugia-web`).

| Item | Used by the repository | Proposal |
|---|---|---|
| Network access `unrestricted` | the one-off need is complete; agents reach infrastructure through the GitHub Actions workflows | change to `limited` (package registries and MCP hosts allowed by default); add an exact host only on a concrete need |
| `LINEAR_API_KEY` | no reference anywhere; Linear was replaced by Jira, now by GitHub | **remove** |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | no code or workflow reference (one historical document mentions the id) | **remove**; Preview access for agents goes through the workflows. Keep only if the Owner wants agent sessions to browse the Access-protected Preview directly |
| `DPG_TEST_ADMIN_EMAIL`, `DPG_TEST_ADMIN_PASSWORD` | no reference | **remove**; a TEST login belongs in a GitHub environment if a smoke test ever needs it |
| Repositories | web only | add `dongphugia-design` and `dongphugia-governance-archive` **only if** reading them inside the session is wanted; the Actions route below already covers inventory and archival without it |

Platform-managed variables in the session (for example `GH_TOKEN`, `GITHUB_TOKEN`, session ingress) are not part of this configuration and are not touched. The user's other cloud environments (`Default`, `DongPhuGia`) were listed, not inspected.

## 2. GitHub environment and repository secrets
"Referenced" means a workflow under `.github/workflows` reads it today.

| Scope | Secret | Referenced | Proposal |
|---|---|---|---|
| `agent-orchestration` | `CLAUDE|CODEX_AGENT_APP_ID/KEY`, `CLAUDE|CODEX_CLOUDFLARE_API_TOKEN`, `CLAUDE|CODEX_SUPABASE_ACCESS_TOKEN` | yes | keep |
| `prod-read-audit` | none (inventory run 46490784620: `(none)`) | only by the one-shot audit workflow | **Isolated**: the secret is gone and the role `dpg_audit_reader` was dropped (#532, run 46487244274). `prod-read-audit.yml` is manual-only, needs an Owner `AUDIT-GO` for an exact SHA and fails without the secret, so it cannot reach Production. The empty environment and the workflow are kept as #532 evidence (the workflow is also a test fixture); deleting them is cosmetic, not a security need |
| repository | `DATABASE_URL`, `DIRECT_URL`, `MIGRATION_PREVIEW_DATABASE_URL` | no | **P1 delete**: repository-level secrets are readable by any workflow, including one added in a pull request |
| repository | `CLOUDFLARE_READONLY_DISCOVERY_TOKEN` | no | **P3 delete** |
| repository | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `M3_ADMIN_API_HMAC_SECRET` | yes | keep; consider moving to an environment |
| `runtime-backup` | `SUPABASE_RUNTIME_MIGRATION_URL`, `SUPABASE_REHOME_DATABASE_URL`, `SUPABASE_RUNTIME_DATABASE_URL`, `SUPABASE_MANAGEMENT_TOKEN`, `B11_VAULT_CONTENTS_TOKEN` | no (only archived workflows from #510 used them) | **P2 delete**: they can write to a database or the management API |
| `runtime-backup` | `BACKUP_AGE_PRIVATE_KEY`, `M4_BACKUP_READER_DATABASE_URL` | yes | keep |
| `runtime-backup` | `M4_BACKUP_DATABASE_URL` | yes (owner fallback) | keep until the reader login is proven, then remove (`docs/ops/credential-management.md`) |
| `runtime-backup` | `B11_RECOVERY_AGE_IDENTITY` | no | **do not delete** until the Owner confirms the key is escrowed elsewhere: it is a recovery asset |
| `catalogue-direct-migration` | `DIRECT_VAULT_TOKEN`, `DIRECT_VAULT_REPOSITORY`, `DIRECT_SOURCE_DATABASE_URL`, `DIRECT_SOURCE_CA`, `DIRECT_TARGET_IMPORT_DATABASE_URL`, `DIRECT_TARGET_READ_DATABASE_URL` | no | **P2 delete** |
| `catalogue-direct-migration` | `DIRECT_CHECKPOINT_AGE_IDENTITY` | no | same recovery-asset rule as `B11_RECOVERY_AGE_IDENTITY` |
| `catalogue-direct-migration` | `DIRECT_TARGET_CA`, `M2_PUBLIC_READ_DATABASE_URL` | yes (Staging release) | keep |
| `production-sql-apply` | `M6_OPERATOR_DATABASE_URL`, `M6_CLOUDFLARE_HYPERDRIVE_TOKEN` | yes | keep; replace the broad operator login by the durable least-privilege `dpg_agent_operator` login |
| `Production`, `cloudflare-staging`, `m3-test-functions`, `m4-production-functions` | all listed secrets | yes | keep |

## 3. Over-broad permissions to narrow
- Both agent GitHub Apps carry `administration=write` and an "All repositories" installation (they cover exactly the three project repositories today). Narrow to "Only select repositories" and drop `administration` unless branch-protection changes are expected.
- Supabase personal access tokens are organisation-wide; Production versus TEST is procedural, not enforced by the token.
- The agent Cloudflare tokens can read billing and members (the Owner kept Billing Read on purpose).

## 4. Cross-repository access without extra tokens
The agent Apps are installed on all three repositories, and the GitHub Actions route uses them: `docs-inventory.yml` (read-only, design), `jira-archive.yml` (write, archive), `repo-access-probe.yml` (per-agent proof). Cloud sessions are bound to the repositories attached to them, so the session itself does not read the design or archive repositories; the workflows do, and the public log carries counts only.

## 5. Source-side revocation (read-only findings, not executed)
Deleting a GitHub secret removes a copy of a credential, not the credential. Live Production consumers through Hyperdrive are `dpg_public_catalogue` (five live sessions) and `dpg_order_intake_login`; the backup lane uses `dpg_backup_reader`.
- **Candidates:** `dpg_direct_import` and `dpg_direct_read` are login roles with BYPASSRLS, no live session, no Hyperdrive configuration and, since the cleanup, no stored credential. Setting them `NOLOGIN` is reversible (`ALTER ROLE ... LOGIN`). It is a Production write, so it ships as a reviewed M6 plan, not by hand; it is not urgent because no stored copy of their passwords remains.
- **Unknown consumer, left alone:** `dpg_migration_login`, `dpg_readonly_login`, `dpg_runtime_login` (no live session). Their only known stored copies were among the deleted `runtime-backup` secrets, but the `admin-api` Edge Function may hold its own connection secret on the Supabase side, which this review cannot read.
- **Already handled:** `dpg_audit_reader` is NOLOGIN; its drop waits for a rollback record on #532.

## Closeout status (2026-12-01, read-only checks; nothing changed by this review)
- `M6_OPERATOR_DATABASE_URL`: shared by every M6 Production SQL operation (preflight, imports, release-check/apply/rollback), not cleanup-only. **Kept.** The least-privilege `dpg_agent_operator` login was planned but does not exist; replacing the broad operator login needs its own reviewed M6 plan. Residual risk: a broad Production operator credential in one environment, reachable by the M6 workflow only (code gates: actor policy, GO evidence, plan digest, drift, concurrency).
- `dpg_direct_import`, `dpg_direct_read`: still LOGIN with BYPASSRLS, 0 sessions, no stored credential in GitHub. Out of the P0 scope; not revoked blindly. `dpg_migration_login`, `dpg_readonly_login`, `dpg_runtime_login`: LOGIN, 0 sessions, consumer unknown (left alone, as above).
- Supabase agent PATs: account-level, effective reach 2 projects (Production and TEST); expiry unspecified. Rotation is an Owner account action when wanted.
- Bunny: used live by the Production Worker for media (bindings and `ADMIN_PRODUCTION_MEDIA_KEY`); no agent credential exists or is needed for current operations.
- Jira: the export read token (`JIRA_*` in `agent-orchestration`) is revoked by the Owner after archive verification; then the three secret names are removed through `credential-cleanup.yml`. No other Jira credential changes.

