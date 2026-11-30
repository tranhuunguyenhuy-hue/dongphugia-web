# D09: access matrix, Owner setup package and simplified gate inventory

**Status:** DRAFT. NOT ACTIVE. No secrets in this file.

This was verified from the Claude Code cloud session on 2026-11-29, 19:30–20:00Z.
The existing gates (#505, #511, #532) stay binding until a validated activation in #535.

## 1. Verified access: Claude Code session (read-only probes)
| Surface | What works today | Identity | Restriction type |
|---|---|---|---|
| GitHub `dongphugia-web` (**public**) | Read/write issues and PRs, dispatch Actions, push to `claude/*` | **Owner account** (`get_me`) | Credential = Owner. Session proxy **blocks** the `secrets`, `variables` and `environments` APIs (HTTP 403, platform) |
| GitHub `dongphugia-design`, `dongphugia-governance-archive` | none | n/a | Session classifier **denied** `add_repo` (platform/session). The archive repo does not exist |
| Cloudflare acct `d54f3402…` | Read works: 1 zone `dongphugia.vn`, Workers (`dongphugia-v1-public-production`, `dongphugia-design-lab`), 5 Hyperdrive, 2 Access apps, KV | Owner user (OAuth MCP) | R2 list HTTP 403 (no scope, or R2 not enabled). Token listing/creation HTTP 403: **cannot mint tokens** |
| Supabase Production `bonxyxluzlxfkdetryoo` | SQL, migrations, advisors, edge functions (`admin-api` v5), logs | Platform connector (Owner) | Writes are possible but bypass the #511 ledger. Not used for writes |
| Supabase TEST `uybumsnyqpwcidjxmfsv` | SQL, `apply_migration`, migrations (36) | Platform connector | — |
| Bunny | Used by code (`BUNNY_STORAGE_*`, `M3_PREVIEW_BUNNY_STORAGE_API_KEY`); no session access | n/a | Credential missing for agents |
| Jira | Read/write MCP | Owner | Keep until the final delta |
| Codex | `chatgpt-codex-connector[bot]` installed; replied to an issue-comment mention within 6 s (#535 comment 7261667365) | Codex GitHub connector | **No Codex cloud environment for this repo** yet, so it cannot execute (Owner package B4). A mention inside backticks still triggers it: only the dispatcher may emit the mention |

**GitHub Actions secrets referenced by workflows (names only):**
- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `M6_CLOUDFLARE_HYPERDRIVE_TOKEN`
- `SUPABASE_PRODUCTION_ACCESS_TOKEN`, `SUPABASE_TEST_ACCESS_TOKEN`
- `M2_PUBLIC_READ_DATABASE_URL`, `M3_TEST_SQL_DATABASE_URL`, `M4_BACKUP_DATABASE_URL`, `M4_BACKUP_READER_DATABASE_URL`, `M6_OPERATOR_DATABASE_URL`, `PROD_READ_AUDIT_DATABASE_URL` (deleted)
- `ADMIN_API_HMAC_SECRET`, `M3_ADMIN_API_HMAC_SECRET`, `ADMIN_PRODUCTION_MEDIA_KEY`, `M3_PREVIEW_BUNNY_STORAGE_API_KEY`
- `BACKUP_AGE_PRIVATE_KEY`, `BACKUP_FAILURE_WEBHOOK_URL`, `DIRECT_TARGET_CA`

**Environments:**
- `cloudflare-staging`
- `m3-test-functions`
- `m4-production-functions`
- `production-sql-apply`
- `runtime-backup`
- `catalogue-direct-migration`
- `prod-read-audit` (deleted)

**Conclusion:** workflows already hold Production-capable credentials. The agents' gap is *attributable identity* and *session reach*, not raw capability.

## 2. Target model (D09 amendment: upfront, project-scoped, equal for both agents)
- **GitHub:**
  - One GitHub App per agent (`dpg-claude-agent`, `dpg-codex-agent`), installed only on `dongphugia-web`, `dongphugia-design` and `dongphugia-governance-archive`.
  - Permissions: Contents, Pull requests, Issues, Projects, Actions, Workflows, Secrets, Environments, Variables, Checks, Deployments (read/write). Administration: none.
  - Attributable: commits and comments show the App bot, not the Owner.
  - Fallback if Apps are not usable: fine-grained PATs on a machine user per agent with the same repos and permissions.
- **Cloudflare:** two account API tokens per agent (TEST and PROD), limited to account `d54f3402…` and zone `dongphugia.vn`.
  - Account permissions: Workers Scripts:Edit, Workers Routes:Edit, Hyperdrive:Edit, Access Apps & Policies:Edit, Workers R2:Edit, Account Settings:Read.
  - Zone permissions: DNS:Edit, Cache Purge, Zone Settings:Edit.
  - No billing, membership or user scopes.
  - Cloudflare cannot split one Worker's Preview from Production at token level, so the separation is procedural (a documented limitation).
- **Supabase:** one personal access token per agent, created from an org member account.
  - Supabase PATs are org-wide, not project-scoped (platform limitation). Mitigation: use the Production PAT only from the `production-*` environments.
  - Database: keep the existing least-privilege login roles. Add a durable `dpg_agent_operator` login per environment (CREATEROLE + schema ownership as needed, no superuser) instead of the short-lived `postgres` URL.
- **Bunny:** one storage-zone password per zone (TEST and PROD) plus an account API key only if purge is needed. Store them as Environment secrets.
- **Storage of all credentials:** GitHub Environment secrets.
  - TEST environments: unrestricted branches.
  - Production environments: `main` only, with required reviewers removed at activation (D09) and the replacement automated checks kept.
  - Rotation: 90 days. Revocation: the Owner deletes the App or token.
- **Agent sessions:** the Claude cloud environment and Codex cloud environment each get the same repo set and a network secret for `api.cloudflare.com`, `api.supabase.com` and `*.bunnycdn.com` hosts (no plaintext).

## 3. Gate inventory and replacement at activation (proposal)
| Today | After activation |
|---|---|
| `GO-PROD`, `STEP-GO`, `ROLLBACK-GO`, `UAT PASS` and `UAT-WAIVER` Owner comments | Workflow verifies: target ref, SHA = `main` head with a green `quality`, actor ∈ agent-App allow-list, plan digest, drift check, task record link. It then runs and posts the audit record |
| Fresh backup < 2 h | **Waived (D09)** for the development phase. Platform backups are kept. The Owner's recovery method is UNVERIFIED. Reassess before customer/order data accumulates |
| Required-reviewer environment approval by the shared Owner account | Replaced by App-actor allow-list + branch rule. The Owner keeps revocation |
| Manual SQL by the Owner | `dpg_agent_operator` via the M6 lane |
| Manual dispatch | D08 event dispatch |

**Kept:** target and ref guards, drift checks, bounded runtime, redaction, the `ops:stop` kill switch, post-change verification, serialized Production concurrency.
