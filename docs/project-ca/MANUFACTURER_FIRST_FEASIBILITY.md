# Project CA — manufacturer-first rebuild: feasibility and lean M1/M2 plan

Issue [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618) · Owner direction "Manufacturer-first Rebuild" and CA-D01–D12 · Claude, manual session · 2026-12-02 ICT.
Status: **feasibility package for PM/Owner review.** Local/isolated execution only; no hosted write, migration, publication or cutover. The earlier [proposal](CATALOGUE_ALIGNMENT_PROPOSAL.md) and PR #620 PoC (legacy-linked candidate layer) are kept as research evidence; this document replaces their target design.

## Verdict

**Feasible now, at $0, on existing infrastructure.** A clean catalogue built directly from manufacturer data was bulk-loaded end to end from the captured official sources: **1,383 in-scope Cards / 1,722 exact sellable codes** for TOTO and INAX, of which **917 Cards are minimum-ready with DPG's existing images and specs, 1,125 with real manufacturer images and 1,145 with manufacturer images plus DPG exceptions** (corrected 2026-12-02: an earlier version counted 20 INAX "no image available" placeholders as manufacturer images; see [MEDIA_PDF_AUDIT.md](MEDIA_PDF_AUDIT.md)), and **1,323 sellable codes carry a reusable DPG price**. A full load takes ~5 s locally, a re-run changes nothing, and the latest batch rolls back exactly (inserts removed, updates restored). The legacy catalogue is only read.

## What was measured (full available source, not samples)

Sources reused without re-crawling: 1,415 cached official product pages (TOTO 980, INAX 435; captured 2026-12-01/02), the two 2026 official catalogues, and read-only Production exports (6,531 retained TOTO/INAX sanitary rows with prices, images and specs). Taxonomy: the approved **10 groups / 48 types**, recovered read-only from the Design Lab R0.5 page (`design.dongphugia.vn/patterns/header-live/`, sha256 `012a240b…`) because the private archive is not reachable from this session.

**Source objects are not items.** Of 1,415 pages: 1,383 in-scope Cards + 26 out-of-scope kitchen items; 29 TOTO pages expose only the site placeholder `#PARENT` (no sellable code); 6 listing codes are each claimed by two pages and 5 more codes collide between items (11 conflicts, all quarantined); 16 INAX codes name several glaze options in one code, e.g. `AL-2094V(EC/FC)` (held). 616 further codes appear only in the PDF catalogues (TOTO 311, INAX 305): counted as M2 leads, not items.

| | TOTO | INAX | Total |
|---|---|---|---|
| Cards (one per manufacturer item, CA-D10) | 963 | 420 | **1,383** |
| Exact sellable codes (incl. published finish options) | 1,302 (501 options) | 420 | **1,722** |
| Held (conflict / ambiguous code) | 5 | 16 | 21 |
| Parts (T10, own review per CA-D12) | 83 codes | 26 | 109 |
| Field completeness per code: price published / description / spec lines / dimensions | 100% / 41% / 99% / 58% | 100% / 100% / 76% / 100% | |
| Minimum-ready codes (MVPD, DPG media + essential facts) | 804 | 341 | **1,145** |
| **Minimum-ready Cards** with DPG media | **576** | **341** | **917** |
| …with real manufacturer images (placeholders excluded) | 787 | 338 | 1,125 |
| …manufacturer images plus DPG exceptions (option C) | 787 | 358 | 1,145 |
| Codes with reusable DPG price (exact 1,013 + documented adapter rule 310) | 956 | 367 | **1,323** |
| Minimum-ready codes without price → RFQ only | 37 | 2 | 39 |

By group (minimum-ready Cards with DPG media / all Cards): TOTO T01 89/190 · T02 11/17 · T03 43/92 · T04 300/402 · T05 29/73 · T06 24/28 · T07 6/6 · T08 67/82 · T09 7/7; INAX T01 114/127 · T02 8/8 · T03 29/59 · T04 109/114 · T05 12/12 · T06 13/15 · T07 9/9 · T08 44/44 · T09 3/3. Per-group detail: [`feasibility-summary.json`](feasibility-summary.json).

Main readiness blockers: Cards without a DPG image (e.g. TOTO toilets 101, bathtubs 34; images exist on the manufacturer site, rights unconfirmed), essential facts missing on official pages (TOTO shower function 77, water type 56, dimensions 33; INAX rough-in 120 — covered for matched items by DPG specs, see source priority), INAX glaze-option codes 16, placeholders 29.

## Recommended target (simple, one identity authority)

New isolated schema **`dpg_catalog`** ([reviewed release plan](../../release/plans/test-ca-m1-catalogue/README.md); the DDL has one source, the plan's SQL): `product` = Card (manufacturer item, DPG display name and 48-type separate from the official title) · `sku` = exact sellable code (placeholder rejected by a check constraint; published finish options are skus of the same Card) · `code` = every code that resolves to a sku, unique per brand+market (exact-code search) · `price` (DPG price per sku, provenance and basis) · `media` (source + rights status) · `legacy_link` (sku → legacy `dpg_app.products.id`, for price/media reuse, URL mapping and order references) · `code_conflict`, `exception`, `import_batch`, `change_log`. Brand+market consistency is enforced by composite foreign keys. Legacy Family/Variant/Relationship tables are **not** carried over. The legacy database stays untouched until a separately authorised cutover; transaction rows keep referencing legacy ids, mapped through `legacy_link`.

**Physical placement:** the new schema inside the **existing** Supabase projects — TEST for M1 (existing release lane, TEST chain), the existing Production project only at an approved cutover. Measured: full current catalogue = ~8 MB (Production DB today 287 MB, TEST 51 MB); no new database, service or storage. Images: reuse the existing DPG CDN (Bunny); manufacturer images are referenced first and mirrored with derivatives later (Owner confirmed the right to use official TOTO/INAX images and PDFs, #618 comment 7327899546; see [MEDIA_PDF_AUDIT.md](MEDIA_PDF_AUDIT.md)). Roles: Admin writer + Public read-only view of eligible items, as in the existing V1 security boundary.

**Source priority by field** (implemented): identity, titles, finish options, specs → manufacturer; price → DPG (its Hita provenance, as of 2026-07-02) only when the legacy row is the **same exact code** or a documented manufacturer convention (INAX white `/BW1` on an item without colour options; TOTO code written without `#`) — never from another finish or configuration; conflicting legacy prices → no price, exception; manufacturer MSRP kept as evidence only; images → manufacturer for each Card and finish option (rights confirmed by the Owner), with gated DPG exceptions (option C, [MEDIA_PDF_AUDIT.md](MEDIA_PDF_AUDIT.md)); essential facts missing on the official page → DPG spec of the exactly matched row, stored separately as secondary.

## Validation (local; reuses earlier results where unchanged)

32/32 tests on isolated PostgreSQL 16 under two collations ([`target.integration.test.mjs`](../../scripts/catalogue-alignment/target/target.integration.test.mjs) + unit tests): unmatched official items imported directly; placeholder never sellable (DB-enforced); finish options keep own code/price; INAX glaze-option code held; listing code on two pages quarantined; cross-brand writes rejected by the database; exact-code search across listing/system/legacy codes; price reused only for the same item, never across finishes, conflicts → none; filter + price on the same option; re-run = 0 changes; changed source version updates with a before-image; missing page → `not_seen` (not archived); rollback restores updates and refuses an older batch. Full-scale run: TOTO 3.3 s, INAX 1.4 s, legacy merge 5.6 s; re-run 0 changes; rollback 0.4 s and re-merge gives an identical report. Two real defects were found by these runs and fixed (listing code wrongly attached to a single finish option; re-run instability of adapter links).

## Shortest path

**M1 Foundation (after scoped acceptance; TEST only, existing lanes, $0, ~5–7 sessions):**
1. `dpg_catalog` DDL + roles/RLS on TEST through a reviewed `release/plans` full-lane plan.
2. First load on TEST: all 1,383 Cards in one batch per brand (measured), legacy commercial merge from a fresh read-only export.
3. Query contracts: Card/option listing, counts, exact-code search, same-option filter/price, eligibility flags (publish/discover/buy/quote/index, CA-D05/D12 exception record), archive reference state (CA-D11).
4. Minimal Admin: run/rollback batch, exception and readiness lists, D12 exception entry.
5. Hosted TEST verification (RLS, performance at full size, rollback, backup scope) and the M1 report.

**M2 Catalogue (in parallel with individually restarted projects):** images: manufacturer originals and derivatives for all Cards, DPG exceptions where the manufacturer image is missing or clearly worse, missing essential facts, parts (109 official + legacy part rows) with their own review, 616 PDF-only codes, 16 glaze-option codes, 29 placeholders, 11 conflicts; then legacy disposition (5,157 legacy rows not matched to a current official item stay preserved for archive/reference and URL mapping) and a separately authorised cutover.

**Now, without further approval:** nothing hosted. Local tooling and evidence are ready on PR #620.

## Open Owner decisions

**None open.** The manufacturer-media permission was confirmed by the Owner on 2026-12-02 (#618 comment 7327899546) and is no longer a blocker. Everything else above is a delegated technical choice.

UNKNOWN: Claude routine pause (Owner-only); whether the recovered 48-type list equals the archived DPG-29/32 record byte for byte (same Owner-approved contract, archive not reachable); hosted performance (M1).
