# Đông Phú Gia V1 — technical handbook

[AGENTS.md](../AGENTS.md) is the shared agent policy (Governance v2.0, [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535)); [Master Roadmap](MASTER_ROADMAP.md) holds the Owner-approved product decisions (120-decision register); this handbook holds technical guidance and links the runbooks. Live work and checkpoints are GitHub Issues, Projects and PRs (Jira export is preserved; final delta export passed; active-work mapping, token retirement and cutover remain tracked in #535; see [docs index](README.md)). Design authority lives in the separate design repository. GitHub PRs, Actions and release issues are engineering evidence; live state is verified at the source (Cloudflare, Supabase, Bunny). Keep scope small; open only the runbook the task needs.

## Architecture

- Cloudflare account `d54f3402b9d112ab64d6135e0e3f1fb1`, one Worker `dongphugia-v1-public-production`. Production https://www.dongphugia.vn; fixed Preview `staging` https://staging-dongphugia-v1-public-production.tranhuunguyenhuy.workers.dev (Access-protected). Never publish a second Worker.
- Source roots: Public runtime `apps/public/worker.ts`; canonical Public UI `src/app/(public)/` and `src/components/`; canonical Admin `src/app/admin/` with its SPA/gateway under `apps/admin-spa/`; database sources `prisma/`, `db/`, `supabase/` (do not apply blindly). `apps/admin/` is not a release target.
- Production artifact: combined Public+Admin Worker built by `npm run build:m3-combined-worker` and released only through `.github/workflows/m4-production-admin-release.yml` (see [CI/CD](ops/v1-fast-release.md)). Active workflows (11, #510): `quality`, `migration-preview` (Local Preview), Staging Release `v1-fixed-preview`, Production Release `m4-production-admin-release`, Production Backup `m4-production-backup`, Performance Monitoring `production-performance`, TEST Database & Backend `m3-admin-api-deploy`, Production Backend Deploy `m4-production-function-deploy`, Production Database Release `m6-production-sql-apply`, Backup Integration Test `existing-backup-source-validation`, Hita Price Crawler `hita-claude-crawl`. Retired workflows: [archive](archive/workflows/README.md). Node 24.13.0, npm 11.6.2, locked dependencies.
- Supabase Free organization Đông Phú Gia Runtime (Singapore): Production `dongphugia-production` `bonxyxluzlxfkdetryoo` (schema `dpg_app`); TEST `dongphugia-staging` `uybumsnyqpwcidjxmfsv`. Separate roles, Hyperdrive and secrets. Do not assume a TEST schema is cleared for writes. Preserve the migration ledger and reviewed checksums.
- Bunny is the media provider (`dpg-products.b-cdn.net`); keep Bunny bytes and DB media metadata distinct.
- Data identity and provenance are authoritative: product model/SKU, canonical path, status, relationships, verified price provenance, Blog dates/body/media. Do not infer missing attributes, price or stock.
- Plan recovery before live changes: a code/Worker rollback never restores SQL or data. The Owner waived pre-change Production backups for the current development phase (D09, `release/governance-policy.json`); platform backups are kept, backups and recovery assets are never deleted, and the Owner's own recovery method is unverified. Reassess before valuable customer or order data accumulates. Incremental infrastructure cost $0.

## Typical task path

Assigned GitHub task issue ([task template](../.github/ISSUE_TEMPLATE/agent-task.md); PM goal/spec/acceptance, one owner label `agent:claude` or `agent:codex`) → branch `claude/<issue>-<slug>` or `codex/<issue>-<slug>` → PR with evidence → `quality` CI → agent self-review and self-merge → for runtime changes, fixed-staging check against the acceptance criteria → serialized Production release by the reviewed lane, with the release record accepted by the gates under `release/governance-policy.json` (Owner NO-GO always wins). Merge is not deploy; compare `main` with the live Worker deployment in Cloudflare. D08 Hybrid synthetic controls, manual entry and handoff passed; real V1 dispatch (`agent-dispatch.yml`) remains OFF pending #535 acceptance and controlled activation. Follow [AGENTS.md](../AGENTS.md) for Claude native launch, Codex manual launch/reopen, interactive PM acceptance, and DEFERRED capabilities; see [GOVERNANCE_V2.md](governance/GOVERNANCE_V2.md) for technical evidence. Project 04.1 and 05 remain HOLD.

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
