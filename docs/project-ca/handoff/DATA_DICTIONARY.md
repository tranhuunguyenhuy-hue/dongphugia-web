# Handoff data dictionary (`ca-handoff/1`)

All files are UTF-8 JSON Lines, one record per line, sorted by `byCodePoint` on the key, newline-terminated. Counts and sha256 of the current build: [`HANDOFF_MANIFEST.json`](HANDOFF_MANIFEST.json). Samples: [`examples/`](examples).

**Stable keys** (never reused, never renamed): Card `brand|market|product_key` (the manufacturer's listing code, exact) and option `brand|market|mfr_code` (the exact sellable manufacturer code, including published finish options). `brand` ∈ `TOTO|INAX`, `market` = `VN`. A code is compared case- and space-insensitively (`code_key` = upper-case without spaces) but keys keep the manufacturer's spelling.

## `items.jsonl` — Card with options (`…/item`)

| Field | Meaning |
|---|---|
| `key`, `brand`, `market`, `product_key` | Card identity (CA-D10: one Card per manufacturer item) |
| `official_title` | manufacturer wording, untouched (the DPG display name is a separate layer, CA-D03) |
| `type48_hint` | approved DPG 10-group/48-type taxonomy id derived from the official wording (a hint: DPG owns taxonomy); `null` = unassigned |
| `kind` | `item` · `set` · `part` (T10, own review) · `kitchen_out_of_scope` |
| `lifecycle` | `current` · `not_seen` (page absent in the latest capture) · `archived` |
| `source` | `url`, `sha256` (page content), `parser`, `captured` window |
| `options[]` | one per exact sellable code |
| `options[].key`, `mfr_code`, `option_label`, `is_option` | exact code; finish label when the manufacturer publishes finish options |
| `options[].status` | `active` · `held` (identity not safe to sell) with `held_reason` ∈ `code_conflict` (one code on two pages) · `ambiguous_code` (several options in one INAX code, e.g. `AL-2094V(EC/FC)`) |
| `options[].specs` | `[label, value]` lines exactly as published |
| `options[].dimensions`, `msrp_vnd`, `msrp_promo_vnd`, `description_chars` | as published (list prices are the manufacturer's, evidence only) |
| `options[].essential_missing` | essential facts (`install_form`, `rough_in`, `seat_kind`, `mounting`, `water_type`, `shower_function`, `dimensions`) the official page does not state for this type |
| `options[].essential_from_dpg` | of those, the facts the exactly matched DPG row states (secondary source) |
| `options[].codes[]` | every code that resolves to this option: `primary`, `page_title`, `system_code`, `legacy_dpg` (DPG alias by documented convention) |
| `options[].dpg_link` | `{match: exact|adapter_rule, rule}` when a DPG row is the same exact item; else `null` |
| `options[].dpg_price_available`, `dpg_price_basis` | whether a reusable DPG price exists (the value itself is not exported) |
| `options[].ready`, `has_media`, `has_specs` | current readiness flags (definition in the README) |

## `images.jsonl` — image URL manifest (`…/image`)

`card_key`, `option_key` (`null` = Card-level), `source` (`manufacturer_site` · `dpg_cdn`), `url`, `host`, `role` (`photo` · `option` · `technical` · `description` · `showroom_photo` · `placeholder`), `primary`, `alt`, `measured` (`format`, `w`, `h`, `bytes`, `sha256` — only for the 390 files measured in the media audit; otherwise `null`: resolution UNKNOWN), `flags` and `selection`.
`flags`: `placeholder` (site "no image available"), `shared_by_cards` and `shared_banner` (≥ 20 Cards use the same URL: colour-chart banner, never a product photo), `showroom_may_show_price_tag`, `multi_finish_composite_risk` (a DPG Card-level photo on a Card with finish options: not finish-exact).
`selection`: `status` `candidate` or `excluded_or_hold` with `evidence[]` reasons; `selected` is always `null` here (the best-image choice is part of Claude's M1 work). DPG rows are included only for exactly linked items.

## `documents.jsonl` — PDF/document URL manifest (`…/document`)

`card_key`, `option_key`, `source` (`manufacturer_page` · `dpg_existing`), `type` (`spec_sheet` · `installation` · `user_manual` · `cad_2d` · `cad_3d` · `other`; DPG additionally `shared_catalog`, `price_list`), `label`, `url` (manufacturer) or `url_ref` (DPG relative reference: `~H…` = third-party CDN `cdn.hita.com.vn`, `~D…` = DPG CDN), `host_class` (`manufacturer` · `google_drive` · `box` · `third_party_hita` · `dpg_cdn` · `empty_slot` · `other`), `revision_hint` (from a `rev` token in the file name; revision not verified by opening the file), `empty_slot`, `not_item_document` (shared catalogue / price list: not an item document). Contents of the PDFs were not opened.

## `pdf-only-leads.jsonl` (`…/pdf-lead`)

Catalogue codes (TOTO GenCat 2026, INAX 2026) that resolve to no official page code and no DPG alias: M2 leads, not items. `key`, `code`, `catalogue` (published version), `source_ref` (`<pdf>#<code>`), `name` (usually `null`).

## `quality-queue.jsonl` — prioritised gaps (`…/queue`)

One line per in-scope Card; deterministic order `priority`, then key. `ready`, `priority` (1 enrichable blocker · 2 needs a decision · 3 needs review · 4 identity · 5 none · 6 optional only), `priority_label`.
`blockers[]` (mandatory, only for Cards that are not ready): `class` — `enrich` (a fact or image is missing: Codex may propose evidence) · `decision` (PM/taxonomy owner decides) · `review` (part Cards, D12) · `identity` (conflict, ambiguous code or placeholder only: resolved by Claude/Admin, not by enrichment); `field`, `reason`, `option_key`, `missing[]`, `note` (where to look). `optional[]`: `description`, `dimensions`, `price` (no reusable DPG price: request-for-quote).
Nothing is inferred: a gap means "not stated in the observed sources".

## `MANIFEST.json`

`counts` (cards, ready/not ready and by priority, blockers by reason, images, documents, leads), `files` (rows, bytes, sha256) and the baseline definition. The public copy is [`HANDOFF_MANIFEST.json`](HANDOFF_MANIFEST.json).
