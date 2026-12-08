# Production cutover: Clean Public renderer (#670)

Prepared on branch `claude/670-prod-readiness-6x9hjw`; nothing here is deployed. Release flag: `public_renderer` in `release/production-flags.json` (`legacy` today). Evidence: `release/prod-ca/evidence/cutover-readiness.json`.

## Two phases
| Phase | What | Changes the live site? |
|---|---|---|
| A | Release plan `prod-ca-catalogue` ([README](../../release/plans/prod-ca-catalogue/README.md)): ceiling 400 MiB, additive `dpg_catalog`, SET-only read hop, Blog column grant, Worker at the candidate SHA with `public_renderer=legacy` | No (additive; legacy renderer keeps serving) |
| B | One reviewed PR copies `release/cutover/production-flags.clean.json` over `release/production-flags.json`; GO-PROD for that exact SHA carries `FLAGS-CHANGE canonical_pricing=off;canonical_brands=-;commerce=off;public_renderer=clean` | Yes: the Clean Public renders www.dongphugia.vn |

## Order and preconditions
1. dongphugia-public PR #2 (DATA_SOURCE identity profile) merged and vendored into `apps/public-clean` (this branch vendors `1da7569c`; the pin on main, `814ed96`, rejects `DATA_SOURCE=production`). Claude 01 vendors newer upstream commits: they must contain that commit.
2. This branch merged to main before Phase A: it carries the `dpg_catalog` backup-scope exclusion; without it the nightly backup fails closed once the schema exists.
3. Recovery gate: latest scheduled `m4-production-backup.yml` run green and under 24 h old (restore rehearsal `gate=PASS coverage=full`). Optional offline copy: the Owner downloads the encrypted artifact (needs the age private key to read).
4. Phase A through the M6/plan lane (TEST chain, `PREFLIGHT-RUN`, `LANE full`, release record by the agent App). Read-only checks after: counts/digests are the plan's own postchecks.
5. Phase B PR. On merge the read-only M4 verify builds the Clean release and runs the packaged smoke (`wrangler dev --remote`, Production Hyperdrive, read-only login): it passes only after Phase A.
6. GO-PROD with the FLAGS-CHANGE line. The lane builds (`scripts/m4/build-production-clean-worker.mts`), checks identity (`DATA_SOURCE=production`, `PUBLIC_DB` = existing Hyperdrive `905f5791…`, no legacy price/commerce vars, no `ORDER_INTAKE_DB`), publishes, waits for the exact SHA on `/api/health`, smokes the real domain (`scripts/m4/clean-production-smoke.mjs`, `scripts/m4/admin-smoke.mjs`) and verifies the deployed bindings and flags.

## Rollback
- Renderer only: Cloudflare version rollback to the recorded `ROLLBACK_TARGET_VERSION` (release evidence), or a reviewed PR setting `public_renderer=legacy` plus the old flags and a new GO-PROD. Data from Phase A stays (additive, harmless to the legacy renderer).
- Data: per-step SQL rollback in reverse order (plan README). Code rollback does not restore data.

## Decision (recorded)
`public_renderer=clean` turns the legacy `commerce` and `canonical_pricing` flags **off**: the cart/order/quote intake API (`/api/commerce/*`) closes and the `ORDER_INTAKE_DB` binding leaves the Worker (the Hyperdrive config and all existing order data stay untouched). This matches the Clean Public design, which holds the cart pages and assists orders by hotline/Zalo.

Confirmed for go-live by the PM in the Claude 02 session on 2026-12-08 ("Tắt giỏ hàng và đơn hàng cũ"), relayed by the user of this session; to be echoed on #670. This is a scope confirmation only: it is not a release approval and no GO-PROD is implied.
