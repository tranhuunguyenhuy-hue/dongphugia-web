# prod-legacy-redirect-probe (#696 R02.1 C)

One SQL step: `dpg_catalog.read_public_legacy_redirect(text[])` resolves the requested legacy slugs to SKU ids first, then probes
`public_option` (VN) and `public_display_option` only for those ids. The current body joins both public views before filtering,
so every call evaluates them for the whole catalogue (~280k buffer hits on TEST for 1 slug or 200). Function body only: the
signature, return type, `STABLE`, `SECURITY DEFINER`, `search_path=pg_catalog`, the 200-slug cap, the output rows (with
multiplicity), the owner `postgres` and the EXECUTE ACL `{postgres, dpg_catalog_ro}` are unchanged. No table, row, grant, role,
policy, binding or Worker change. `privileged: true` only because the replaced definition keeps `SECURITY DEFINER`.

## Pinned artifacts
| File | Role | Pin |
|---|---|---|
| `001-legacy-redirect-probe.sql` | UP (`CREATE OR REPLACE`) | new body `md5(prosrc)` = `563ca405cd784ed08fc7a372c833dd63` |
| `001-legacy-redirect-probe.rollback.sql` | DOWN: the current definition, body byte-identical | `md5(prosrc)` = `e30709b3560d681343b541e4715aefa9` |
| `001-legacy-redirect-probe.pre.sql` | drift guard and post-rollback condition | `md5(pg_get_functiondef)` = `a2d5e8292734ef3ebc3dc0926e001753` (TEST = Production, read 2026-12-16) |
| `001-legacy-redirect-probe.post.sql` | new body + attributes + ACL, then a 200-slug equivalence (`EXCEPT ALL` both ways) | evaluated lazily (`CASE`) |

The plan digest (`node scripts/release/plan.mjs digest prod-legacy-redirect-probe`) changes with any byte of `plan.json` or the SQL.

## Evidence (TEST `uybumsnyqpwcidjxmfsv`, temporary; nothing persisted)
- The candidate was run as a session-temporary function and inline query. Results: whole mapping set in 35 batches of 200 (6,539 real + 350 missing slugs), 6,536 rows = all
  mapped, `EXCEPT ALL` both ways 0/0, same states (public 6,488, held 44, retired 4), `review` and missing slugs return no row.
  Edge cases: >200 entries, duplicates, `NULL`, `''`, empty and `NULL` arrays. Same result. The pinned UP body is token-identical to the tested body (whitespace only).
- Function call, warm: 1 slug 932 ms / 281,994 hits → 55.7 ms / 1,301 hits; 200 slugs 1,143–1,679 ms / 282,591 → 180–282 ms / ~14.5k.
- This is not a migration on TEST. The persistent change happens only through this plan: TEST chain `release-apply`, then Production M6.

## Lane, gates and abort conditions
1. Merge this plan to `main` only **after** the A Worker release, or as its own release. Merging moves `main`, and a release scope that contains
   a plan is lane `full`.
2. TEST chain at the exact `main` SHA: `m3-admin-api-deploy.yml` `operation=release-apply plan_id=prod-legacy-redirect-probe
   step_id=legacy-redirect-probe plan_digest=<digest>`. This is a TEST SQL write and needs its own authorization.
3. Production read-only preflight: `m6-production-sql-apply.yml` `operation=release-check`. It must report `ready` (precheck true,
   no ledger row). Anything else is drift: stop.
4. GO record (`GO-PROD <sha>`, `PLAN prod-legacy-redirect-probe <digest>`, `PREFLIGHT-RUN <id>`, `LANE full`, UAT line) by an allowed
   author. `step_approval: automated` replaces `STEP-GO` with code checks.
5. M6 `release-apply`. The lane holds the single-writer advisory lock and requires ≥ 8 MiB headroom (2026-12-16: 362.9 MB of 419.4 MB). It runs
   the precheck (drift → `PLAN_PRECHECK_FAILED_DRIFT`, nothing written). Then, in **one transaction** with `statement_timeout 30s` and
   `lock_timeout 5s`: UP, postcheck and the ledger row. Any failure or timeout rolls the whole transaction back: the old function stays,
   no ledger row, no partial state.
6. After apply: `release-check` shows `applied`. Run a Public smoke of three legacy URLs: one public → 301 `/san-pham/<code>`, one held → 302 fallback,
   one retired section → 410. Status and `Location` must not change.

## Rollback (independent of the Worker)
M6 `operation=release-rollback`. It runs the DOWN SQL, then the precheck must hold again (exact old definition, owner and ACL),
and the ledger is set to `rolled-back`. No runtime dependent exists, so `ROLLBACK_RUNTIME_DEPENDENT` cannot block it. A Worker rollback
neither needs nor undoes this step. Both Workers work with both function versions, because the output is identical.
