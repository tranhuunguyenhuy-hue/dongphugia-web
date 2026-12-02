# Project CA — Manufacturer catalogue alignment: research, architecture proposal and M1 plan

Issue [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618) · decision register CA-D01–D09 ([comment](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618#issuecomment-7323098213)) · Claude (accountable), manual session · evidence captured 2026-12-01/02 UTC.

**Superseded as target design by [MANUFACTURER_FIRST_FEASIBILITY.md](MANUFACTURER_FIRST_FEASIBILITY.md) (Owner "Manufacturer-first Rebuild", 2026-12-02); kept as research evidence.** Original status: **PROPOSAL for PM/Owner review.** This is the "research/architecture proposal first" step. It approves nothing by itself: no final schema, migration, Production write, card-unit decision or project restart. Everything executable here runs locally or on a throwaway PostgreSQL schema. Roadmap sections 2, 4 and D3 are read as the baseline under review; this document does not edit them.

## 1. Summary

- **Preflight done.** D08 dispatcher off (`AGENT_DISPATCH_ENABLED=false`, Agent Ops run 46730549139; next dispatcher run skipped), no live lease, session, branch or WIP overlap; AGENTS.md / GOVERNANCE_V2.md record Manual Mode (#619).
- **Manufacturer evidence captured** from official Vietnam sources only: TOTO 980 product pages + GenCat 2026, INAX 435 sanitary pages + Catalogue 04/2026 (1,415 pages, 0 fetch failures, polite manual run). Hita blocks automated clients and was not bypassed; stored Hita data is secondary only.
- **The manufacturers do not share one hierarchy.** TOTO sells toilet+seat **sets** under their own codes, publishes **finish variants** with exact codes and prices, and writes one item under several code forms. INAX sells **bodies** and separate **"+" combinations**, and uses colour suffixes only where a colour choice exists. Legacy codes follow Hita conventions, not the manufacturers'.
- **Legacy reconciliation (6,531 rows):** 1,212 exact manufacturer matches, 1,220 candidates needing review, 640 combinations the manufacturer does not publish, 37 conflicts from duplicate official pages, 3,422 without official evidence (2,408 of them spare-part types). Main products: TOTO 50%, INAX 76% exact or candidate. 626 official items have no legacy row (M2 additions). No duplicate identity among exact matches.
- **The MS885 Family grouping disagrees with TOTO wording** (DE2/DE4 are not ECOWASHER; DE6 is) and Production holds none of its 18 accepted memberships: Project 03 grouping must be revalidated, as #618 anticipated.
- **Recommendation:** keep the DPG commercial rows as they are and add a small, separate **manufacturer layer** (items, exact codes, evidence-backed relations, review queue) linked 1:1 when verified (option B). Exact-code only; everything weaker is a candidate; nothing is merged, grouped or bundled by DPG. Validated locally: 19/19 tests (round-trip, no inferred groups, same-item filter/price coherence, idempotent rerun, exact rollback) and a full-scale load of all 6,531 legacy rows and 2,546 official records (verified links = exact matches, rerun no-op, rollback to zero); one merge defect found and fixed.
- **Needs PM/Owner:** D-1 card unit, D-2 archive vs 6.8 deletion, D-3 publication rule for unverified legacy rows. Then M1 (foundation on TEST, 5–8 sessions, $0) and M2 (catalogue completion in parallel).

## 2. Decisions requested (one consolidated set)

Technical choices (schema shape, adapters, matching rules, workflow, tests) are delegated and are not asked here. Three business/terminology/Listing-unit decisions are material:

| # | Decision | Recommendation | Alternatives | Why it matters |
|---|---|---|---|---|
| **D-1** Card unit (CA-D06, Roadmap 4.1/4.3/4.10) | **A. One card per manufacturer item; only the manufacturer's published finish options are grouped inside that card. Seat, configuration and size differences are separate cards, cross-linked as related items.** | B. Every finish code its own card (strict item-first). C. Keep 4.10's DPG-grouped functional Product | A follows the manufacturers' own pages (TOTO shows finishes as options of one item; seats are different set codes and prices) and keeps one card per thing a customer actually chooses. B multiplies near-identical cards (269 TOTO legacy bases have several finish rows). C needs DPG grouping that CA-D06/D07 rule out |
| **D-2** Discontinued items: archive, not delete (CA-D02 vs Roadmap 6.8) | **Confirmed discontinued/superseded catalogue items move to an archived status; identifiers, URLs (or 301 to an evidenced successor), evidence and history are kept; no deletion of catalogue rows** | keep 6.8 deletion for explicitly discontinued rows | 6.8 authorises deletion; CA-D02 asks for archival handling. Only one can govern catalogue rows |
| **D-3** Publication of legacy rows without manufacturer evidence | **Target rule: not listed until verified or accepted as an Admin exception (CA-D05). Transition: no change to what is live today until M2 has resolved them; parts/spare parts (most of the unmatched rows) get their own eligibility review** | publish unverified rows with an "unverified" marker | Section 5: most unmatched rows are spare parts and legacy combinations; the rule decides how many items the site shows after cutover |

No decision is needed on Hita (secondary only, as specified) or on price policy (unchanged).

## 3. Sources and method

| Source | Authority | What was used | Version / capture |
|---|---|---|---|
| TOTO Vietnam product pages `vn.toto.com` (Vietnamese) | manufacturer | item title code, "Mã sản phẩm", official item title, recommended retail and promotional price "/1 bộ sản phẩm", finish selector (exact codes, own prices), technical lines, documents, "similar products" | 980 pages from the 5 product sitemaps, captured 2026-12-01/02 |
| TOTO General Catalogue 2026 (PDF, 212 pages) | manufacturer | item codes mentioned (text layer is partial; many pages are artwork) | PDF modified 2026-06-19, sha256 `86695a7f…3f03` |
| INAX Vietnam product pages `www.inax.com.vn/vi/products/…` (sanitary sections only) | manufacturer | code, item title, type label, colour swatch, list and promotional price, spec table, downloads | 435 pages from the product sitemap, captured 2026-12-01/02 |
| INAX Catalogue A5 Ver 04/2026 (PDF, 107 pages) | manufacturer | item codes and same-line prices (combinations, seats, bodies) | PDF dated 2026-03-24, sha256 `413d5567…b771` |
| TOTO spec sheets (TSKT), installation manuals | manufacturer | spot checks only (e.g. "TSKT Bàn cầu một khối MS885D Rv09" lists MS885DT2…DW18) | per document |
| Hita (`hita.com.vn`) | secondary seller | **not fetched**: the site serves a Cloudflare challenge to automated clients; it was not bypassed. Hita data already stored in DPG (`source_url`, `hita_product_id`, 10,663 source mappings) is used as secondary evidence only | — |
| TDM (`www.tdm.vn`) | secondary seller | not needed for identity; robots allows product pages. Not used | — |
| DPG Production (`bonxyxluzlxfkdetryoo`), read-only `supabase_read_only_user` | legacy | 6,531 retained TOTO/INAX sanitary rows and their structures | export sha256 `a0cce8ab…a5c5` (6,531 rows) |
| DPG TEST (`uybumsnyqpwcidjxmfsv`), read-only | legacy/pilot | `dpg_pilot` (synthetic 03.9 pilot) and `dpg_v1` target schema shape | read-only queries |
| Private archive `dongphugia-governance-archive` | governance evidence | **not accessible from this session** (repository attach refused by the session's permission policy). The approved 10 groups / 48 assignable types list (DPG-29/32) and DPG-34/36/40/43/47 originals could not be re-read | UNKNOWN |

Method and limits:
- Fetching was manual, sequential, at most one request per 1.2 s per site, robots-allowed paths only, cached so a rerun fetches nothing. Raw pages, PDFs and the full parsed evidence stay in private working storage, not in this public repository; only aggregates, a few identity samples and the reproducible tools are committed. Digests of the inputs are listed above.
- Exact identity only. A legacy row is linked to a manufacturer item automatically only when its raw code equals a code the manufacturer itself publishes (comparison ignores case and whitespace only). Every weaker rule produces a **candidate** with the rule named. No grouping, bundle, family or configuration is inferred from code punctuation.
- "Absent from captured official pages" is reported as such; it is never treated as discontinued (CA-D02).

## 4. How TOTO and INAX identify what they sell (Vietnam)

The two manufacturers use different, internally consistent conventions. None of them is a universal Series → Model → SKU tree.

**TOTO Vietnam**
- A product page is one sellable item. It shows a **title code** and a separate **"Mã sản phẩm"** (system code), and a recommended retail price "/1 bộ sản phẩm". Example: title `MS885DW25`, code `MS885DW25#XW`, "Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET dòng S5 – TCF34461GAA", 32,233,000 ₫ (promotional 24,175,000 ₫).
- **Toilet + seat sets have their own set code.** `MS885DW25`, `MS885DE6`, `MS885DT8` are different items (electronic WASHLET, ECOWASHER, soft-close seat) with different prices; the seat is named in the title. The official spec sheet "Bàn cầu một khối MS885D" groups twelve such set codes on one document, which is manufacturer evidence of a model group, not of one sellable item.
- **Wall-hung sets** are titled with their component codes joined by "/" and one trailing finish (`CW522EA/TCF796CZ/WH172AT/MB171M#SS`), while the system code uses another form (`CW522EAW_TCF796CZNW1_WH172AT_MB171M`). Both are the same item; neither is invented by DPG.
- **Finish variants** are published as a finish selector with exact codes and their own prices (`TLG01309BB#MBL`, Đen mờ, 15,590,000 ₫). The page's own entry may be the site placeholder `#PARENT`, which is not a manufacturer code: the default finish's exact code is then not published on that page.
- **Series** appear as manufacturer wording: "WASHLET dòng S1/S2/S5/SX…", collections (G, L, GO, GB, NEOREST).
- Captured: 980 Vietnamese product pages, all priced. 566 show a title code different from the system code; 246 titles are "/" sets; 133 publish a finish selector (488 finish codes); 128 use the `#PARENT` placeholder; 224 are flagged New and 268 Sale. Named WASHLET lines on item titles: S2 22, S5 22, S7 14, S1 7, C2 4, SX 2, SW 2, C5 1. The site writes some system codes without "#" (`MS885DE2XW` beside `MS885DW24#XW`). The 2026 General Catalogue text layer adds 439 codes (no same-line prices).

**INAX Vietnam (LIXIL)**
- A product page shows the item code (`AC-969VN`), an item title, a type label ("Bàn cầu 1 khối"), a colour swatch, list price and promotional price.
- **Toilet + seat combinations are separate official items** with a "+" code (`AC-969+CW-S15VN`, 8,310,000 ₫). Inside the combination the body appears as `AC-969`, not `AC-969VN`; the two strings are not assumed to be the same item.
- **Colour codes** appear only where a colour choice exists (`AC-G216VN/BW1` and `AC-G216VN/BKG`, both in the 2026 catalogue). Most official INAX codes have no colour suffix.
- **Glaze/option notation inside one code**: basins such as `AL-2094V(EC/FC)` name several options in one code; `AL-…` and `L-…` versions of the same shape are separate pages. Which exact option is transacted is not stated: an ambiguous-code case.
- Captured: 435 Vietnamese sanitary pages (toilet 121, accessories 89, shower 62, basin 61, bathroom faucet 48, kitchen faucet 15, urinal 13, bathtub 12, bidet 8, shower-toilet 6), all priced, all showing a single white swatch (no colour selector on pages). The 04/2026 catalogue adds 692 codes, 166 with a same-line price, mostly combinations and seats.

**Legacy DPG (Hita-derived) conventions differ from both:** TOTO sets carry a finish on every component (`CW522EA#NW1/TCF796CZ#NW1/WH172AT/MB171M#SS`); INAX codes carry `/BW1` on 645 of 2,090 rows; some legacy codes are DPG/dealer combinations that no manufacturer page publishes.

## 5. Evidence matrix (brand × legacy group)

Denominators: legacy = retained TOTO/INAX sanitary rows by their stored DPG group; official = captured official product pages, grouped by a wording hint ([group-hints.mjs](../../scripts/catalogue-alignment/group-hints.mjs), reporting only). "Exact-linked" = official items reached by at least one exact legacy code. Catalogue-only codes = codes found only in the official catalogue PDFs.

**TOTO** — official product pages 980 (fetch failures 0), catalogue-only codes 311; legacy rows 4441.

| Legacy group | Legacy rows (active) | Exact | Candidate | Unpublished combination / partial | Conflict | No official evidence | Official items (pages) | …exact-linked | …without legacy row |
|---|---|---|---|---|---|---|---|---|---|
| (official, unclassified) | 0 (0) | 0 | 0 | 0 | 0 | 0 | 9 | 9 | 0 |
| Bồn cầu (incl. legacy toilet parts) | 984 (366) | 48 | 101 | 65 | 0 | 770 | 94 | 3 | 27 |
| Bồn tắm | 528 (200) | 169 | 128 | 15 | 2 | 214 | 249 | 189 | 24 |
| Bồn tiểu | 91 (41) | 11 | 22 | 8 | 0 | 50 | 34 | 12 | 1 |
| Lavabo | 114 (102) | 17 | 58 | 1 | 0 | 38 | 99 | 25 | 23 |
| Nắp bồn cầu | 29 (22) | 2 | 16 | 0 | 0 | 11 | 114 | 36 | 36 |
| Phụ kiện bồn cầu | 41 (39) | 0 | 0 | 0 | 0 | 41 | 15 | 15 | 0 |
| Phụ kiện phòng tắm | 193 (83) | 119 | 21 | 0 | 0 | 53 | 138 | 115 | 22 |
| Sen tắm | 1655 (886) | 302 | 333 | 495 | 4 | 521 | 299 | 257 | 36 |
| Thân bồn cầu | 2 (1) | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 |
| Vòi chậu | 803 (317) | 322 | 197 | 16 | 31 | 237 | 363 | 300 | 32 |
| Vòi rửa chén | 1 (0) | 1 | 0 | 0 | 0 | 0 | 11 | 0 | 11 |
| **Total** | **4441 (2057)** | **991** | **876** | **600** | **37** | **1937** | **1425** | **961** | **212** |

Classes: candidate_base_code_finish_unverified 674 · candidate_same_code_without_hash 134 · candidate_same_component_codes 68 · conflict_multiple_official 37 · dpg_combination_components_official 323 · exact_official_code 991 · no_official_evidence 1937 · partial_components_official 277. Duplicate identity groups 0; review groups 183.

**INAX** — official product pages 435 (fetch failures 0), catalogue-only codes 305; legacy rows 2090.

| Legacy group | Legacy rows (active) | Exact | Candidate | Unpublished combination / partial | Conflict | No official evidence | Official items (pages) | …exact-linked | …without legacy row |
|---|---|---|---|---|---|---|---|---|---|
| Bồn cầu (incl. legacy toilet parts) | 861 (640) | 8 | 211 | 37 | 0 | 605 | 121 | 0 | 10 |
| Bồn tắm | 41 (31) | 3 | 12 | 0 | 0 | 26 | 12 | 0 | 0 |
| Bồn tiểu | 168 (135) | 11 | 16 | 0 | 0 | 141 | 13 | 0 | 2 |
| Lavabo | 89 (86) | 3 | 65 | 3 | 0 | 18 | 61 | 2 | 32 |
| Máy sấy tay | 1 (1) | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| Nắp bồn cầu | 28 (27) | 0 | 26 | 0 | 0 | 2 | 6 | 1 | 3 |
| Phụ kiện phòng tắm | 149 (139) | 50 | 14 | 0 | 0 | 85 | 97 | 74 | 0 |
| Sen tắm | 356 (293) | 72 | 0 | 0 | 0 | 284 | 62 | 58 | 4 |
| Vòi chậu | 396 (300) | 74 | 0 | 0 | 0 | 322 | 48 | 48 | 0 |
| Vòi rửa chén | 1 (1) | 0 | 0 | 0 | 0 | 1 | 15 | 0 | 15 |
| **Total** | **2090 (1653)** | **221** | **344** | **40** | **0** | **1485** | **435** | **183** | **66** |

Classes: candidate_documented_suffix 344 · exact_official_code 221 · no_official_evidence 1485 · partial_components_official 40. Duplicate identity groups 0; review groups 4.

**Real cases (official evidence, legacy class):**

| Case | Manufacturer evidence | Legacy rows → class | What it shows |
|---|---|---|---|
| Same bowl, different seats (TOTO MS885) | current pages: `MS885DW25#XW` (WASHLET S5, 32,233,000 ₫), `MS885DW24#XW` (S2), `MS885CDW23/24/25#XW`, `MS885DE6#XW` (ECOWASHER TCW11S), `MS885DE2XW` / `MS885DE4XW` ("nắp đóng êm kèm vòi rửa nước lạnh" TCW07S / TCW1211A), `MS885DT2XW` / `MS885DT8XW` (soft-close) — 10 current items | 18 legacy rows: 5 exact, 4 `candidate_same_code_without_hash`, 9 not seen on current pages (CDW12/15/17, DT3, DW6/7/11/14/16) | each seat set is its own item and price; DE2/DE4 are **not** ECOWASHER in TOTO wording, unlike the MS885 contract's `ecowasher` group; `MS885CDW25` and `MS885DW25` have the same seat and price but different codes (the difference is not stated, so they are never merged) |
| Finish variants (TOTO) | 133 pages publish a finish selector with 488 exact finish codes, each with its own price (e.g. `TLG01309BB#MBL`, 15,590,000 ₫); 128 pages show the site placeholder `#PARENT` | 674 `candidate_base_code_finish_unverified` | finish codes are manufacturer items; an unpublished finish stays a candidate |
| Same model on two official pages (TOTO) | e.g. `TLG01301V` and `TLG01301V#PARENT` on separate pages | 37 `conflict_multiple_official` | manufacturer-site duplicates go to review, not auto-merge |
| Wall-hung set under two codes (TOTO) | title `CW522EA/TCF796CZ/WH172AT/MB171M#SS`, system code `CW522EAW_TCF796CZNW1_WH172AT_MB171M` | legacy `CW522EA#NW1/TCF796CZ#NW1/WH172AT/MB171M#SS` → `candidate_same_component_codes` (68 such rows) | one item, several code forms; the legacy finish placement differs |
| Series across types (TOTO WASHLET S5) | "WASHLET dòng S5 – TCF34461GAA" on one-piece (`MS885DW25`), two-piece (`CS986GW25`) and wall-hung sets (`CW812REA/TCF34461GAA/…`); the seat alone is `TCF34461GAA#NW1` | seat row exact | a seat line is a manufacturer series across toilet types, not a variant group |
| Dealer-made combinations (TOTO) | valve `TBG04302VA` and many hand showers are separate official items | 20 legacy rows pair `TBG04302VA` with 20 different hand showers → `dpg_combination_components_official` (323 such TOTO rows) | combinations the manufacturer does not publish; CA-D07: not presented as manufacturer configurations |
| Body + seat combinations (INAX) | `AC-969VN` (body) and `AC-969+CW-S15VN`, `AC-969+CW-S32VN-1` (combinations; catalogue 04/2026) are separate items; inside the combination the body string is `AC-969` | `AC-969VN/BW1`, `AC-969+CW-S15VN/BW1` → `candidate_documented_suffix`; `AC-969/BW1` → no evidence | combination codes are official items; `AC-969` = `AC-969VN` is not assumed |
| Colour codes (INAX) | `AC-G216VN/BW1` and `AC-G216VN/BKG` both published | `/BW1` exact; legacy `AC-G216VN/BKG-DEN` → no evidence | a colour suffix is official only where a colour choice exists |
| Glaze options inside one code (INAX) | `AL-2094V(EC/FC)` on one page; `AL-2094VFC` elsewhere | `AL-2094EC/BW1`, `AL-2094FC/BW1` → no evidence; `AL-2094VFC/BW1` → candidate | ambiguous code: which option is sold must come from the manufacturer |
| Duplicate legacy identity (INAX) | `L-2298V` | `L-2298V` exact and `L-2298V/BW1` candidate → one review group (5 such pairs) | two DPG rows for one manufacturer item: reviewed, never auto-merged |
| Market/version mismatch | TOTO spec sheet "MS885D Rv09" lists DW4 and DW18 (the contract's catalogue gaps), which are not current pages; INAX legacy `C-504VAN/BW1` vs current official `C-514VAN` | not seen / no evidence | absence from current pages is "not seen", not discontinued (CA-D02) |
| Parts and spare parts | INAX P-traps (`A-325PS`) and siphons are official items; most part codes are not on the product sites | parts are 1,048 of 1,937 TOTO and 1,360 of 1,485 INAX no-evidence rows | parts need their own manufacturer source (spare-parts lists) in M2 |

## 6. Legacy reconciliation

Read-only Production audit, 2026-12-02 (`supabase_read_only_user`, ref `bonxyxluzlxfkdetryoo` verified). Scope = the retained TOTO/INAX sanitary rows that #597 named as the V1 target inventory; tiles (209) and kitchen (103) stay preserved outside this scope.

| Legacy structure | TOTO | INAX | What it is | Disposition in the proposal |
|---|---|---|---|---|
| `products` rows (active / legacy inactive) | 4,441 (2,057 / 2,384) | 2,090 (1,653 / 437) | Hita-derived commercial rows; ids, SKUs, slugs, prices, history | kept as the DPG commercial item; linked to manufacturer items, never re-keyed |
| legacy `sale_status = discontinued` | 318 | 119 | explicit legacy flag | archive candidates only with manufacturer evidence (CA-D02, D-2) |
| rows with a usable price | 3,128 | 1,801 | existing price policy | unchanged |
| SKU conventions | `#` finish on 2,535; `/` composite on 875; 553 `is_combo` | `/` on 665 (645 are `/BW1`/`/BKG`); `+` on 206; 10 `is_combo` | Hita/dealer code forms | aliases with role `legacy_dpg`; adapters produce candidates |
| bases with several finish rows | 269 bases / 1,823 rows | — | finish variants in legacy | verified only where the manufacturer publishes the finish code |
| base and suffixed row both present | — | 5 pairs (e.g. `L-2298V` and `L-2298V/BW1`) | possible duplicate identity | exception for review |
| `product_variant_groups` (529 groups) | configuration 1,965 rows, colour 404, seat type 313, size 190 | seat type 233, configuration 177, colour 5, size 4 | Hita-normalised candidate groupings | candidate evidence only; not converted (4.24) |
| `product_relationships` | 8,519 (57 resolved), both brands | | Hita component links | candidate `contains` evidence; verified only with manufacturer text |
| `product_package_items` | 7,796 (0 resolved), both brands | | "included item" labels | kept as legacy description |
| `product_source_mappings` | 10,663 (6,451 products), both brands | | Hita source URLs | secondary evidence (`secondary_seller` codes) |
| `product_spec_values` | 53,844 (6,516 products), both brands | | Hita-normalised specs | stays the DPG attribute layer with provenance |
| `product_families` / config groups / gaps / memberships | MS885: 1 / 3 / 2 / **0** | — | Project 03 Family pilot | preserved; see discrepancy in section 13 |
| order / quote line references to these rows | `dpg_commerce`: 2 order lines, 1 quote line; `dpg_app`: 0 / 0 (both brands) | | transaction history | untouched |

Reconciliation against manufacturer evidence (section 5) is per row and deterministic. Classes: `exact_official_code` (raw code equals a published code) · `candidate_documented_suffix` (INAX `/BW1`/`/BKG` on an official base code) · `candidate_base_code_finish_unverified` (TOTO base code official, this finish code not published) · `candidate_same_code_without_hash` (TOTO's site writes the same code without `#`, e.g. `MS885DE2XW`) · `candidate_same_component_codes` (TOTO set with the same component codes, finish placement differs) · `dpg_combination_components_official` / `partial_components_official` (a combination the manufacturer does not publish) · `conflict_multiple_official` · `no_official_evidence` (absent from the captured official pages and catalogues; not discontinuation).

| Result per legacy row | TOTO | INAX | Total |
|---|---|---|---|
| `exact_official_code` (manufacturer-backed) | 991 | 221 | **1,212** (18.6%) |
| candidates (TOTO: finish unverified 674, `#` omitted 134, same components 68; INAX: colour suffix 344) | 876 | 344 | 1,220 |
| combination not published by the manufacturer / partial components | 600 | 40 | 640 |
| conflict (same code on two official pages) | 37 | 0 | 37 |
| no official evidence (absent from captured pages and catalogues) | 1,937 | 1,485 | 3,422 |
| …of which spare-part/accessory types (`phu-kien-*`) | 1,048 | 1,360 | 2,408 |
| **Total legacy rows** | **4,441** | **2,090** | **6,531** |

Main products (non-part types): TOTO 3,033 rows → exact 813, candidate 702 (50.0%); INAX 698 rows → exact 191, candidate 342 (76.4%). Parts: TOTO 1,408 → 25.0%; INAX 1,392 → 2.3% (part codes are mostly not on the product sites).
Duplicate identity (two exact legacy rows of one item): 0. Review groups (several legacy rows → one official item, at least one as candidate): TOTO 183, INAX 4.
Official items with no legacy row at all (M2 additions, pages + catalogue codes): TOTO 447 (212 product pages), INAX 179 (66 product pages).
DPG price vs manufacturer recommended price (INAX, exact/candidate rows with both): different in all 455 compared rows — DPG prices are dealer prices; the policy is unchanged and manufacturer prices stay evidence.

Historical evidence reused: #431 exact SKU matrix (series facets, 128 TOTO SKUs verified then) and #432/#433 pilot are SKU-per-card history; #617 notes legacy spec 139 options unassigned; #597 03.8 per-ID reconciliation (6,843 TOTO/INAX ids; 19/21 differences dispositioned) is consistent with the 6,531 sanitary rows used here. Synthetic 03.9 pilot results (`dpg_pilot`, 17,766 synthetic products) are pilot evidence, not production rows, and are not counted here.

## 7. Recommended data contract

### 7.1 Glossary (DPG term → what each manufacturer calls it)

| DPG term | Meaning | TOTO VN | INAX VN |
|---|---|---|---|
| Manufacturer item | One thing the manufacturer publishes under its own code in one market catalogue | the item behind a product page: title code + "Mã sản phẩm" (e.g. MS885DW25 / `MS885DW25#XW`) | product page "Mã sản phẩm" (e.g. `AC-969VN`) |
| Manufacturer code | The exact string, punctuation kept; an item can carry several (roles below) | title code, system code, set code `CW522EA/TCF796CZ/WH172AT/MB171M#SS`, alternate system code `CW522EAW_TCF796CZNW1_WH172AT_MB171M` | item code; colour-suffixed code only where published (`AC-G216VN/BW1`, `/BKG`) |
| Manufacturer set | An item the manufacturer sells as one unit made of other items | toilet + seat sets ("Bàn cầu … kèm nắp …"), wall-hung sets, shower sets; price "/1 bộ sản phẩm" | combinations `AC-969+CW-S15VN` ("Bồn cầu … kết hợp nắp rửa cơ") |
| Finish variant | Same item in another manufacturer finish with its own exact code and price, published as an option of the same item | finish selector, e.g. `TLG01309BB#MBL` (Đen mờ) | colour pair published in the catalogue (`/BW1`, `/BKG`) |
| Series / line | A manufacturer-named grouping used for marketing or seat technology | "WASHLET dòng S1/S2/S5/SX/C2/C5/S7", collections G, L, GO, GB, NEOREST | "S200/S400/S600 line" |
| Component / spare part | An item named as part of a set or sold as a part | bowl, WASHLET seat, in-wall tank, flush plate | body, seat `CW-…`, siphon, P-trap `A-…` |
| DPG commercial item | Existing `dpg_app.products` row: DPG id, DPG SKU, slug, display name, taxonomy, price, publication | — | — |

### 7.2 Layers (CA-D04 hybrid)

1. **Evidence layer** — `source_documents` (URL, kind, authority manufacturer/secondary/legacy, market, language, version, content sha256, capture time) and `source_records` (raw code, raw name, raw parsed payload, parser version). Append-only; identical content is a no-op.
2. **Manufacturer layer** — `mfr_items` (brand, market, primary code, item kind, catalogue status, official wording) with `mfr_item_codes` (every code and its role; **one code key → one item per brand+market**), `mfr_item_relations` (typed: `contains`, `finish_variant_of`, `compatible_with`, `superseded_by`, `spare_part_of`, `accessory_of`; each with evidence and status candidate/verified/rejected) and `mfr_series` + members (manufacturer-named only). No universal Series → Model → Product → SKU hierarchy; adapters (TOTO, INAX) hold the only brand-specific rules and each rule cites official evidence.
3. **DPG layer** — the existing `products` row remains the commercial item (immutable id, legacy SKU kept, slug, display name, taxonomy, attributes, price, eligibility). `product_mfr_links` connects it to at most one **verified** manufacturer item and vice versa; candidate links coexist for review only.
4. **Exception queue and batches** — `import_batches`, `exceptions` (code conflict, duplicate, unpublished combination, missing source, ambiguous code, brand mismatch) and `change_log` (before/after per change, for exact rollback of a batch).

Candidate DDL: [`scripts/catalogue-alignment/candidate-schema.sql`](../../scripts/catalogue-alignment/candidate-schema.sql). It is a validation candidate, not a migration.

### 7.3 Cardinalities and evidence rules

- brand+market+code key → exactly one manufacturer item (unique index). A legacy SKU is an alias with role `legacy_dpg`, never a second identity.
- DPG commercial item 0..1 ↔ 0..1 manufacturer item when **verified** (two partial unique indexes); a link must not cross brands (database trigger).
- `verified` link: raw code equals a published code, or a reviewer accepts a candidate with the rule and evidence recorded.
- `finish_variant_of` verified only when the manufacturer publishes the exact finish code as an option of the same item. `contains` verified only when the manufacturer text or spec sheet names the component; the code's punctuation alone gives at most a candidate.
- Series membership only from manufacturer wording (item title, spec sheet, line page). A DPG display grouping, if ever needed, is a separate, labelled DPG object.
- Catalogue status `current` requires a current official source; `not_seen` is a flag, not discontinuation; `discontinued_confirmed`/`superseded` need explicit evidence (CA-D02). Archival keeps codes, links, evidence and transaction history.
- Price policy unchanged (4.13/4.14): the DPG price stays on the DPG item. Manufacturer recommended prices are stored as evidence with date and source.

### 7.4 Options compared

| | A. Columns on `products` only | **B. Manufacturer layer + link (recommended)** | C. Rebuild the Project 03 Product/SKU target first |
|---|---|---|---|
| Shape | add `mfr_code`, `mfr_status`, evidence JSON to each DPG row | about ten small tables beside the existing catalogue (evidence, items, codes, relations, series, links, batches, exceptions, change log); `products` unchanged | new Product parent + SKU child tables, migrate all rows |
| Manufacturer truth vs DPG data | mixed in one row; aliases, sets and finish relations do not fit | separated; DPG normalisation stays on `products` with provenance | separated, but grouping must be decided before data exists |
| Duplicates / conflicts | not enforceable across aliases | unique code key per brand+market; exceptions table | enforceable, but only after regrouping |
| Migration complexity | low now, high later | additive, no change to existing rows, rollback = drop the new tables | high: every row re-keyed, URLs and order references re-mapped |
| Admin UX | one form, no evidence view | evidence view + review queues; existing product form unchanged | new forms for Product and SKU |
| Future brands | per-brand columns creep | new adapter + same tables | depends on the hierarchy chosen |
| Existing Family / variant tables | ignored | kept; MS885 Family maps to a manufacturer evidence group, legacy variant groups become candidates | replaced |
| Cost / risk | $0 / medium | $0 / low (additive, isolated) | $0 / high |

B keeps every existing id, slug, price, order reference and the MS885 preservation contract intact, and lets M2 complete data without blocking other work (CA-D09).

## 8. Manual import and reconciliation workflow (CA-D08)

1. **Capture** (manual run): fetch official pages and catalogue text into private storage; record URL, sha256, capture time and parser version.
2. **Parse and stage**: raw records exactly as published. Re-staging identical content changes nothing.
3. **Reconcile** by exact code key inside brand+market. Results: new item, unchanged, changed fields (versioned), alias conflict, duplicate legacy rows, unpublished combination, not seen.
4. **Review** in Admin: only exceptions and candidates need a person; exact matches do not. Reviewer accepts or rejects a candidate with a reason; accepted exceptions stay visible.
5. **Apply** idempotently in one batch with before/after change log; nothing is deleted. A rerun of the same input is a no-op.
6. **Rollback** a batch exactly (its own inserts and updates only); DPG commercial rows, prices and transactions are never touched by the import.
7. **Update handling**: a changed official price or title becomes a new evidence record and a versioned field change; an alias that moves to another item is a conflict for review, never an automatic move.

No recurring synchronisation, crawler service, schedule, credential or paid service.

## 9. Admin, Listing, PDP, Search and SEO contracts

These follow CA-D05/D06/D07 and keep the validated commerce and security rules. Items marked **(D-1)** depend on the card-unit decision in section 2.

| Area | Contract |
|---|---|
| Card unit **(D-1)** | One card per DPG commercial item that is verified-linked to a manufacturer item of kind item or set. Manufacturer-published finish variants of that item are options inside the card; each option is still its own DPG commercial row (own SKU, price, eligibility). Seat, configuration and size differences are different manufacturer items, so different cards. |
| Card default data | Name, image and price of the default option: the manufacturer's default finish when published, otherwise the lowest DPG id among eligible options (deterministic). Unpriced → `Liên hệ báo giá`. |
| Filters and counts | A card matches when one option satisfies every selected facet and the price range at once (OR inside a facet, AND across facets, 4.11); the card then shows that option. Counts are distinct cards, before pagination. Proven by the "same concrete item" test in section 10. |
| Variant interaction | Selecting an option changes code, price, image, specs and eligibility together (4.23). Related manufacturer items (other seats or sizes of the same manufacturer group) are links, not options. |
| Exact code search | Any published code, alias or legacy DPG SKU resolves to exactly one DPG commercial item; the PDP opens with that option preselected (3.1, 4.24). Ambiguous or partial input lists results; no automatic redirect. |
| Sets and components | A manufacturer set is one transactable unit at its own price. Components are listed separately only when the manufacturer publishes them as items and the eligibility rule passes (CA-D07). No DPG-made bundles. Unpublished legacy combinations stay preserved but are not presented as manufacturer configurations. |
| Publication (CA-D05) | Listing eligibility = verified manufacturer link ∧ catalogue status current ∧ eligible primary type ∧ required display data ∧ no open blocking exception, with Admin-managed exceptions recorded. Buy, RFQ, index and search eligibility stay separate (4.14). |
| Price, voucher, quote | Unchanged: price on the DPG item, existing price and voucher rules, quote-only when unpriced. Manufacturer recommended price is evidence only. |
| URLs and SEO | Existing product URLs are kept; nothing is merged, so no merge redirects. Canonical = the card's default option when finish options are grouped **(D-1)**. Archived items keep their URL with an archived state, or 301 to a successor only with `superseded_by` evidence. Series pages only where the manufacturer series has independent value (2.5); none are auto-created. |
| Order history | Untouched. Production order and quote lines already snapshot `product_id`, SKU and name (`dpg_commerce.order_lines`/`quote_lines`, `dpg_app.order_items`/`quote_items`); since nothing is re-keyed they stay valid. M1 proposes adding the manufacturer code to new snapshots. |
| Admin | Manufacturer item view (codes, evidence, relations, status), link review queue (candidates by rule), exception queue, batch import preview → apply → rollback. The existing product form keeps DPG fields (display name, taxonomy, attributes, SEO, price, publication exception). |

## 10. Validation (local and isolated only)

Fixture: [`fixtures/representative-cases.json`](../../scripts/catalogue-alignment/fixtures/representative-cases.json) — six real official items (TOTO set with seat, TOTO wall-hung set under two code forms, TOTO finish variant with its own price, INAX body, INAX seat, INAX combination; identity facts only) and ten legacy rows (real legacy conventions plus synthetic negatives: duplicate row, dealer combination, wrong brand, no evidence). Tests: [`catalogue-alignment.test.mjs`](../../scripts/catalogue-alignment/catalogue-alignment.test.mjs) (parsers, reconciliation) and [`candidate-schema.integration.test.mjs`](../../scripts/catalogue-alignment/candidate-schema.integration.test.mjs) (throwaway PostgreSQL schema `ca_candidate`; local PostgreSQL 16 and the CI PostgreSQL 17 service).

| Criterion (#618 spec item 6) | Result | Evidence |
|---|---|---|
| Exact manufacturer code round-trip (`#`, `/`, `+`, `_`, alternate codes of one item) | **PASS** | integration "round-trips every published manufacturer code" |
| No inferred group, configuration or bundle | **PASS** | only published items are created; `AC-969` is not assumed to be `AC-969VN`; a dealer combination creates nothing |
| No duplicate item | **PASS** | unique code key per brand+market in the database; a second legacy row of the same item becomes a candidate + `duplicate_candidate` exception |
| Correct market and brand identity | **PASS** | brand-scoped reconciliation; database trigger rejects a cross-brand link (`23514`) |
| Grouping only from manufacturer evidence | **PASS** | `finish_variant_of` verified only from the published finish selector; `contains` stays candidate unless the manufacturer text names the component |
| Filter and price on the same concrete item | **PASS** | "Đen mờ ≤ 12,000,000" returns no card although the parent finish costs 10,231,000; "≤ 16,000,000" returns one card |
| Deterministic rerun | **PASS** | reconciliation independent of input order; re-import and re-link are no-ops (0 changes); id-free snapshot identical |
| Safe rollback and rebuild | **PASS** | batch rollback removes exactly its rows, DPG rows untouched, double rollback refused, rebuild gives the identical snapshot |
| Real-data research run (all 6,531 legacy rows vs all captured official pages and catalogue codes) | **PASS as research** | section 5 counts; not a verification of the full catalogue. Rerun on the same inputs is byte-identical (summary sha256 `2873f3c6…`) |
| Full-scale candidate load on a local throwaway PostgreSQL ([`fullscale-validate.mjs`](../../scripts/catalogue-alignment/fullscale-validate.mjs), refuses non-local hosts) | **PASS** | 2,546 official records → 2,409 manufacturer items, 2,972 codes, 452 verified finish relations, 129 candidate compositions; 6,531 legacy rows → 1,212 verified links (= the exact count in section 6) + 1,097 candidate links; 108 exceptions (68 code conflicts, 40 named components missing from captured sources). TOTO import 2.8 s, INAX 1.5 s; re-import and re-link 0 changes; rollback of every batch returns all candidate tables to 0 and leaves the 6,531 DPG rows untouched |
| Defect found by the full-scale run | **FIXED** | the first run produced 1,249 verified links: the importer merged an item into another when its code was another page's title code (68 such codes across the captured official pages; 37 legacy rows carry one). Now such a code is a `code_conflict` exception, never a merge, and legacy rows carrying it get candidate links only; covered by a new fixture case |
| Hosted TEST execution, Admin flows, performance | **DEFERRED** to M1 | — |
| Crosswalk to the approved 48 types | **UNKNOWN** | archive not reachable (section 13) |

Local result: 19/19 tests passed (unit 13 + isolated PostgreSQL 6, local PostgreSQL 16); the CI PostgreSQL 17 result is recorded on the PR.

## 11. Impact on Roadmap decisions, projects and design

| Roadmap item | Impact | Action |
|---|---|---|
| 4.1 Functional Product-centric; 4.3 group by verified manufacturer/function/attributes | **Changes the grouping basis**: DPG no longer groups different manufacturer codes into one Product by function; only manufacturer-published finish variants share a card | decision D-1 |
| 4.10 One card per Product, representative SKU matches | Structure kept; "Product" becomes the manufacturer item and "SKU" its published finish options | decision D-1 |
| 4.2 Model as identifier; 4.4 immutable ids; 4.5 optional verified series; 4.6 variants/compatibility/packages distinct | Consistent; manufacturer code is the identifier, no Model entity, series only from manufacturer wording, typed relations with evidence | none |
| 4.7–4.9 typed attributes, provenance, unknown/none/n.a.; D3 contexts | Unchanged; manufacturer specs are stored raw as evidence beside the DPG attribute layer; D3's smart-unit vs separate-seat rule is supported by set/item kinds | none |
| 4.11 same item satisfies all filters; 4.13/4.14 price and eligibility | Unchanged; validated in section 10 | none |
| 4.22 target independent of legacy; 4.24 audit all TOTO/INAX records, exact SKU preselect, no fabricated combinations | Reinforced; this proposal is that audit | none |
| 6.8 deletion of explicitly discontinued records | **Conflicts with CA-D02** archival handling | decision D-2 |
| 2.5 series not a variant group; 2.9 search | Consistent | none |

| Project | Impact |
|---|---|
| 03 (closed #597) | Closure preserved. Affected contracts to reconcile at restart: 03.2/03.3 grouping basis (D-1), 03.6 physical schema (additive manufacturer layer), 03.7 card/option query contract, 03.8 mapping (re-baselined on manufacturer links). 03.9 pilot results stay valid as synthetic evidence. |
| 04.1 (HOLD, #598 frozen Listing/Card) | Card shows one item; finish options as an in-card selector if D-1 = A. Reconcile the frozen card states (swatch/option row, "related items" link) when 04.1 restarts. |
| 05 (HOLD) | Flows for option selection, related items, exact-code search; needs 04.1 handoff. |
| 06 | R1 Catalogue Foundation = M1 schema, import, link review; R2 Discovery = card/option query. Hosted verification and #597 deferrals still apply. |
| #617 series readiness | Becomes `mfr_series` data in M2 (official membership only). |
| #431/#432/#433 | Historical SKU-per-card pilot; its verified series facets are reusable as candidate series evidence. |

Why the card model moved: #431–#433 (21/11) made every SKU a card with series as a facet. Roadmap 4.10 (Project 03, 27/11) moved to one card per functional Product to avoid near-duplicate cards for the same item in several finishes and to count Products consistently. CA-D06 keeps item-first discovery and forbids automatic grouping. Option A satisfies both: the manufacturer, not DPG, decides which codes are options of one item.

## 12. Plan: M1 foundation and M2 catalogue

**M1 Foundation Ready** (after acceptance of this proposal; isolated/TEST only; existing release lanes for any hosted step):

| # | Task | Output | Gate |
|---|---|---|---|
| M1.1 | Physical schema for the manufacturer layer (additive tables, RLS: Admin read/write, Public read of verified views only) | reviewed migration + `release/plans` full-lane plan, TEST chain | TEST apply + readback; no Production |
| M1.2 | Import tooling as Admin-initiated batch (this repository's parsers + staging import) | full current TOTO/INAX evidence imported on TEST | rerun no-op; rollback exact |
| M1.3 | Legacy linking on TEST from a read-only Production export | verified links, candidates by rule, exceptions | counts reconcile to the export |
| M1.4 | Query contracts: card/option listing, counts, exact code search, PDP option switch | API/query tests incl. filter+price coherence | hosted TEST tests |
| M1.5 | Admin: manufacturer item view, link review, exception queue, batch preview/apply/rollback | Admin pages on Staging | Staging smoke |
| M1.6 | M1 acceptance report: PASS/FAIL/UNKNOWN/DEFERRED per criterion, impact matrix update, safe parallel plan | report on #618 | PM/Owner acceptance |

Estimated M1 effort: 5–8 agent working sessions, $0. Projects 04.1/05/06 can restart individually after M1 acceptance (CA-D09).

**M2 Catalogue Ready** (parallel with eligible projects after M1): complete current official TOTO/INAX items in scope; resolve candidate links (review queue) and exceptions; archive treatment for confirmed discontinued items (D-2); coverage report with explicit denominators (official current items, legacy rows, verified links, accepted exceptions). Source refresh is a manual batch (CA-D08).

Risks and rollback: all M1 changes are additive; rollback = drop the new tables (TEST) and revert the PR; DPG rows, prices, URLs and transactions are never modified by imports. Official sites can change markup: the parser is versioned and a failed parse is an exception, not a silent gap.

## 13. Gaps, UNKNOWN and DEFERRED

| Item | State | Note / next step |
|---|---|---|
| Approved 10 groups / 48 assignable types list (DPG-29/32) | **UNKNOWN** | Private archive not reachable from this session. The matrix uses the legacy Production groups (`dpg_app.subcategories`); crosswalk to the 48 types at M1 when the archive is readable |
| DPG-34/36/40/43/47 originals | UNKNOWN (not re-read) | #597 records were used instead |
| MS885 preservation contract: 18 accepted memberships | **Discrepancy** | Production and TEST `dpg_app` hold the MS885 family, 3 configuration groups and the 2 catalogue gaps, but **0 memberships** (read-only, 2026-12-02). The contract's protected origin is the `public` schema baseline (`db/postgres-migrations/0001…`). No data action; reconcile at M1 |
| Hita pages | not fetched | Cloudflare challenge to automated clients; not bypassed. Stored Hita mappings used as secondary evidence |
| Official pages outside sitemaps; spare-parts catalogues | DEFERRED to M2 | Many legacy part codes are not on the product sites (see matrix) |
| Historical/discontinued status | UNKNOWN per item | Absence is not discontinuation (CA-D02); archive treatment needs explicit evidence (D-2) |
| Hosted TEST tests of the candidate | DEFERRED to M1 | Local/CI isolated PostgreSQL only now |
| Image rights for manufacturer media | UNKNOWN | Out of scope here; existing media and #617 note apply |
| Claude native routine pause | UNKNOWN (Owner-only) | Owner action listed in the preflight checkpoint |

## 14. Reproduce

Aggregates and samples of this run: [`evidence-summary.json`](evidence-summary.json) (legacy export sha256 `a0cce8ab…a5c5`). Raw pages, PDFs and the per-row results are private working evidence, not committed.

```sh
# 1. capture (manual, polite; output outside the repository)
NODE_USE_ENV_PROXY=1 node scripts/catalogue-alignment/fetch-official.mjs --brand toto --out "$OUT"
NODE_USE_ENV_PROXY=1 node scripts/catalogue-alignment/fetch-official.mjs --brand inax --out "$OUT"
pdftotext -layout <TOTO GenCat 2026.pdf> toto.txt; pdftotext -layout <INAX Catalogue 04-2026.pdf> inax.txt
# 2. read-only legacy export (Production, SELECT only) -> legacy.json (id, sku, b, sub, pt, a, ...)
# 3. parse + reconcile + aggregate
node scripts/catalogue-alignment/build-evidence.mjs --cache "$OUT" --legacy legacy.json --out "$EVIDENCE" \
  --catalogue-text-toto toto.txt --catalogue-text-inax inax.txt
# 4. full-scale candidate load on a LOCAL throwaway PostgreSQL (refuses other hosts)
node scripts/catalogue-alignment/fullscale-validate.mjs --pg postgresql://postgres@127.0.0.1:55433/postgres \
  --legacy legacy.json --evidence "$EVIDENCE"
# 5. tests (unit always; integration on an isolated PostgreSQL)
npx vitest run scripts/catalogue-alignment/
CA_CANDIDATE_PG_URL=postgresql://postgres@127.0.0.1:55433/postgres npx vitest run scripts/catalogue-alignment/
```
