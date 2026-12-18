# Đông Phú Gia V1 — technical handbook

[AGENTS.md](../AGENTS.md) is the shared agent policy (Lean AI Delivery v1.0, retaining the safeguards from [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535)); [Master Roadmap](MASTER_ROADMAP.md) holds the Owner-approved product decisions (120-decision register); this handbook holds technical guidance and links the runbooks. Live work and checkpoints are GitHub Issues, Projects and PRs (Jira export is preserved; final delta export passed; active-work mapping, token retirement and cutover remain tracked in #535; see [docs index](README.md)). Design authority lives in the separate design repository. GitHub PRs, Actions and release issues are engineering evidence; live state is verified at the source (Cloudflare, Supabase, Bunny). Keep scope small; open only the runbook the task needs.

## Architecture

- Production combined Worker `dongphugia-v1-public-production` at https://www.dongphugia.vn; independent TEST-only staging https://dongphugia-public-staging.tranhuunguyenhuy.workers.dev (public/noindex; Admin/API app auth). Legacy fixed Preview stays Access-protected. No extra Worker or domain without authorization.
- Current Public renderer: vendored `apps/public-clean`; legacy Public runtime `apps/public/worker.ts`, legacy UI `src/app/(public)/` and `src/components/`; Admin `src/app/admin/` and `apps/admin-spa/`; database sources `prisma/`, `db/`, `supabase/` (do not apply blindly). `apps/admin/` is not a release target.
- Production artifact: combined Public+Admin Worker built by `npm run build:m3-combined-worker` and released only through `.github/workflows/m4-production-admin-release.yml` (see [CI/CD](ops/v1-fast-release.md)). Active workflows (10, #510; #717 L1): 01 Quality Check (`quality`, `migration-preview`), 02 Staging (`v1-fixed-preview`), 03 Production (`m4-production-admin-release`), Maintenance · Production Backup (`m4-production-backup`), Performance Monitoring `production-performance`, TEST Database & Backend `m3-admin-api-deploy`, Production Backend Deploy `m4-production-function-deploy`, Production Database Release `m6-production-sql-apply`, Backup Integration Test `existing-backup-source-validation`. Retired workflows: `hita-claude-crawl` (#717 L1; see [Legacy Cleanup record](governance/LEGACY_CLEANUP_717.md)), [archive](archive/workflows/README.md). Node 24.13.0, npm 11.6.2, locked dependencies.
- Supabase Free organization Đông Phú Gia Runtime (Singapore): Production `dongphugia-production` `bonxyxluzlxfkdetryoo` (schema `dpg_app`); TEST `dongphugia-staging` `uybumsnyqpwcidjxmfsv`. Separate roles, Hyperdrive and secrets. Do not assume a TEST schema is cleared for writes. Preserve the migration ledger and reviewed checksums.
- Bunny is the media provider (`dpg-products.b-cdn.net`); keep Bunny bytes and DB media metadata distinct.
- Data identity and provenance are authoritative: product model/SKU, canonical path, status, relationships, verified price provenance, Blog dates/body/media. Do not infer missing attributes, price or stock.
- Plan recovery before live changes: a code/Worker rollback never restores SQL or data. The legacy development waiver (D09, `release/governance-policy.json`) remains a machine configuration, not authority to omit release-specific backups. R03/R04 fresh backup and restore rehearsal passed (#695); monthly Catalogue backup remains HOLD; platform backups are kept, backups and recovery assets are never deleted, and the Owner's own recovery method is unverified. Reassess before valuable customer or order data accumulates. Incremental infrastructure cost $0.

## Typical task path

Assigned GitHub task issue ([task template](../.github/ISSUE_TEMPLATE/agent-task.md); PM goal/spec/acceptance, one owner label `agent:claude` or `agent:codex`) → branch `claude/<issue>-<slug>` or `codex/<issue>-<slug>` → PR with evidence → `quality` CI → risk-based self-review/self-merge or required independent review → for runtime changes, fixed-staging check against the acceptance criteria → serialized Production release only with explicit Owner GO-PROD at the exact SHA, by the reviewed lane, with the release record accepted by the gates under `release/governance-policy.json` (Owner NO-GO always wins). Merge is not deploy; compare `main` with the live Worker deployment in Cloudflare. D08 is suspended; Manual Mode per AGENTS.md. Public First accepted #670; Post-Go-live roadmap controls new scope.

## References — read only as needed

- Release and rollback: [CI/CD](ops/v1-fast-release.md); [M4 Admin plan](deploy/m4-production-admin-plan.md); [fixed Preview](deploy/cloudflare-fixed-preview-production.md); [M2 rollback](deploy/m2-fixed-preview-runbook.md); [M3 Preview runbook](deploy/m3-fixed-preview-runbook.md); [Admin API runbook](deploy/m3-admin-api-runbook.md).
- Database and backup: [Production read path](deploy/postgresql-production-adoption-contract.md); [database security](deploy/supabase-runtime-security-boundary.md); [backup/restore](deploy/runtime-backup-recovery.md); [backup recovery runbook](ops/m5-backup-recovery-runbook.md); [CDN normalization](ops/m5-legacy-cdn-normalization-plan.md).
- Product and UI contracts: [Product/Family preservation](deploy/product-family-preservation-contract.md); [pricing](adr/0020-v1-product-pricing-contract.md); [canonical Public UI](adr/0023-preserve-canonical-public-ui-through-cloudflare-runtime-adapters.md); [historical price display](adr/0024-restore-historical-public-prices-on-cloudflare.md).
- [Publishing API source reference](integrations/README.md): regression/audit only, not a work order.

## History — completed restoration (not gates for new work)

| Milestone | Outcome | Issue |
| --- | --- | --- |
| M1 | Production Public on PostgreSQL Products and Blog | [#307](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/307) |
| M2 | Fixed Preview `staging`, Public parity | [#308](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/308) |
| M3 | Legacy Admin on Preview with real Auth/RBAC/CRUD | [#309](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/309) |
| M4 | Accepted Admin promoted to Production | [#310](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/310) |
| M5 | Audit, backup gate, CDN normalization | [#311](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/311) |

Master [#306](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/306). Older procedure documents are in Git history. SQL, safety/backup controls, fixtures and proof manifests stay untouched unless the assigned issue requires a reviewed change.
