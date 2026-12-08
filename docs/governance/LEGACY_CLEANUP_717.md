> **GOVERNANCE RECORD** — Legacy Cleanup L1–L4 (#717, Owner-approved handoff comment 7528256258). Git history is the archive; no archive copy lives in the working tree.

# Legacy Cleanup L1–L4 — manifest and residual dependencies

**Immutable history reference:** `79039b1cc3e71ab2aa676799f4e8decc54c8fb4f` (main before the cleanup). Any removed path is recoverable with `git show 79039b1:<path>`; the exact removed list is `git diff --name-status --diff-filter=D 79039b1 <cleanup-head>`.

Scope rules kept: no database write or data deletion, no SQL executed, no Production publish or `GO-PROD`, no new Issue/repository, no history rewrite. Old Commerce (backend, API, cart store, `dpg_commerce` schema, legacy product ids) is **not** a baseline for Release 02 Commerce; that must be built from the accepted Project 03 contracts and the pilot logic.

## Removed from the working tree (174 files, 26,873,944 B)

| Level | Group | Files | Note |
|---|---|---|---|
| L1 | `docs/ops/hita-448/**` (unpinned) | 110 | crawl/review/handoff research; the 23 files pinned by the M6 allowlist stay (see below) |
| L1 | `docs/ops/hita-466/**`, `docs/ops/hita-sanitary-batch-448.md`, `docs/ops/price-release-470/*.md` | 6 + 1 + 4 | historical evidence documents |
| L1 | `scripts/hita-price-audit/**` crawler, importer, reports, inventories, fixtures, samples | 29 | planner closure stays (below) |
| L1 | `.github/workflows/hita-claude-crawl.yml` | 1 | manual crawler workflow retired (workflows: 11 → 10) |
| L2 | `src/lib/commerce/**`, `src/components/commerce/**` | 4 + 6 | cart store, client, flags, cart/receipt/CTA UI |
| L2 | `apps/public/app/api/commerce/**`, `apps/public/src/runtime/commerce-intake(.test).ts` | 3 + 2 | guest cart/order/quote intake (the only Public writer) |
| L2 (dependents) | legacy `gio-hang` and `dat-hang-thanh-cong` pages in both legacy trees, `design-v1/cart.tsx`, `design-v1/receipt.tsx`, `canonical-purchase.test.tsx` | 8 | only consumers of the removed Commerce modules |

Explicit candidates: 209. Removed: 166 (L1 151 + L2 15). Not removed: 43 (L1 35 pinned or in the planner closure, L3 8). Plus the 8 dependents above, so 174 files in total. Candidate counts are not a quota.

## Behaviour changes (all fail-closed)

- `/api/commerce/*` and `/api/orders` are `not-found` in every environment, flag state and binding state (`worker-policy.ts`; tests updated). The route entries left `packages/app-contracts`. `PUBLIC_COMMERCE` and `ORDER_INTAKE_DB` no longer influence the legacy Worker or its page cache key.
- Legacy renderer product pages, header, shell and purchase panel keep the contact-only actions (call / Zalo quote) that Production and Staging already showed with commerce OFF. No cart or mini-cart UI remains.
- The security contract test now asserts that no Public source except the read-only snapshot DB imports `pg` and that the intake files stay deleted.
- Clean Public (`apps/public-clean`), Admin SPA, Catalogue, release guard and recovery tooling are untouched.

## Retained dependencies (not removed, with the precise blocker)

| Asset | Why it stays |
|---|---|
| `scripts/m6/allowlist.json` + `build-allowlist.mjs` pin 23 Hita CSV/approval files, `docs/ops/price-release-470/voucher-lane/*` (2) and `scripts/hita-price-audit/prod-import.mts` | The protected Production SQL lane (`m6-production-sql-apply`) is also the lane of reviewed release plans; `release/plans/prod-ca-catalogue` and `release/prod-ca/manifest.json` cover `scripts/m6/*`. Retiring the named #470 operations means editing pinned lane code and a covered plan, which needs its own reviewed `full` lane release. Applied-plan evidence and rollback inputs are preserved. |
| `scripts/hita-price-audit/` planner closure: `prod-import*.mts`, `quality-gate-core.mts` and their tests, `owner-accepted-package.test.ts` | Imported by the pinned planner; tested against the pinned files. |
| `supabase/prod-prep/470/**` (20), `supabase/commerce-v1/**` (8) — **L3** | Pinned by the M6 allowlist (`commerce-v1/001*`), used by `admin-api` sales inbox tests, backup coverage tests and the audit/preflight SQL, and tied to the live ACL and the rollback path. No dependency proof allows physical removal without a replacement Commerce contract. **Non-authoritative**: reference history and rollback only, never a baseline for new Commerce. SQL files were not edited (their pins and the risk lane stay valid). |
| `scripts/m4/configure-commerce.mjs`, `scripts/release/flags.mjs` (`commerce` flag), `m4-production-admin-release.yml` legacy branch, `apps/public/m4-production-dispatch.mjs` binding scrub list | Release guard asserts Production has `commerce=off`, no `PUBLIC_COMMERCE`, no intake binding. Keep until a new Commerce flag contract replaces it. Do not turn the legacy flag on. |
| `apps/public/worker.ts` + `src/worker-policy.ts`, `m3-admin-envelope.mjs`, `m3-admin-gateway.mjs`, `m4-admin-upload.mjs`, `m4-production-dispatch.mjs`, `worker.m4-production-clean.template.mjs`, package/lock/wrangler | Production artifact build and Staging CI. |
| `src/app/(public)/`, `apps/public/src/design-v1/`, `apps/public/app/`, `public/_design-v1/`, `public/p06-b/`, `apps/admin/`, root Next/Prisma tooling, `scripts/legacy-recovery/` | Still referenced by root `build:admin`/`build:apps`, typecheck, tests, `p06b-hosted-smoke.mjs`, `clean-public-hosted-smoke.mjs`, design-audit scripts and the legacy renderer branch of the release workflow. Non-authoritative runtime references only; the legacy renderer must not be revived. |
| 89 byte-identical extra copies | Not deleted on hash equality alone (different URLs and builds may need the same bytes). |

## Verification evidence

See the #717 closeout comment (exact SHA, commands and PASS / FAIL / UNKNOWN per criterion).
