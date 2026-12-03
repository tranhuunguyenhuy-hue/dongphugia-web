# Direct catalogue ingest (Foundation): read, create, update, activate, recover

Project CA ([#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618)), TEST project only (`dpg_catalog`). One short contract for the developer agents: what a row is, how to dry-run it, how to write it, how to activate it, how to read it back and how to undo it. Numbers below were **measured** on TEST on 2026-12-03 (read-only SQL); UNKNOWN is said where nothing was measured. Table and column meanings of the M1 contract stay in [DATA_DICTIONARY.md](DATA_DICTIONARY.md); the patch rows (values, content, media, commercial) in [M2_PATCH_PACKAGE.md](M2_PATCH_PACKAGE.md).

## The path (no PR, no CI, no per-item upload, no Owner approval for a data write)
1. Write a package (`catalogue-ingest/1`) or a read request (`catalogue-item-read/1`) as JSON. Executable examples (synthetic `ZZ-EXAMPLE-*` codes; every file is validated and run by the tests):
   - manufacturer-evidenced items, one TOTO and one INAX: [ingest.example.json](examples/ingest.example.json), read: [item-read.example.json](examples/item-read.example.json);
   - a **DPG-only** item (Production-only product) with its legacy mapping, alias, reused DPG image and document: [ingest-dpg-only.example.json](examples/ingest-dpg-only.example.json); its **held → active** change: [status-activate.example.json](examples/status-activate.example.json); read by old slug / old id / alias: [item-read-legacy.example.json](examples/item-read-legacy.example.json).
2. `node scripts/catalogue-alignment/handoff/ingest-payload.mjs <file.json>` validates the shape and prints `payload_gz_b64` + `payload_sha256` (gzip + base64, at most 56,000 characters; split a larger package).
3. Dispatch the lane through Agent Ops as your own App (the lane holds the TEST SQL credential; you hold none):
   `gh api -X POST repos/<owner>/<repo>/actions/workflows/agent-ops.yml/dispatches -f ref=main -f inputs[agent]=<claude|codex> -f inputs[action]=dispatch -f inputs[workflow]=m3-test-catalogue-import.yml -f 'inputs_json={"approved_source_sha":"<main HEAD>","operation":"m2-ingest-check","uat_issue":"618","payload_gz_b64":"…","payload_sha256":"…"}'`
4. Operations (the run log prints counts, stages, reasons and ids, never row text): `m2-ingest-check` (every check and write runs, then everything is rolled back; `would_change`), `m2-ingest` (the same package for real), `m2-item-read` (exact items), `m2-rollback` (undo the latest batch). The run log ends with `CA_IMPORT status=PASS` and one JSON line (`status`: `validated`, `applied`, `read`); a refused package ends the run **failed** with `CA_IMPORT status=REJECTED` and the same JSON line carries the reasons.
5. Order that is always safe: `m2-ingest-check` → `m2-ingest` → `m2-item-read` → (replay `m2-ingest`: `noop: true`, no new batch) → only if wrong `m2-rollback`.

## Which row for which job
| Job | What to write |
|---|---|
| New item with a manufacturer page | item row, `source.authority` `manufacturer` |
| **New DPG-only item** (exists on the DPG website, no manufacturer page, or none captured yet) | item row, `source` = `dpg_legacy` / `legacy_export` (its url + the sha256 of the exported legacy row), `legacy` link(s), optional `legacy_dpg` alias codes |
| Reuse an existing DPG image, gallery image, technical drawing or document link | `media_meta` patch row: `source` `dpg_cdn`, `rights` `dpg_existing`, the **exact existing URL** (no copy, no re-upload) |
| Price (valid price) or "Liên hệ báo giá" | price: `commercial` patch kind (unchanged); unknown price: write nothing, the option is **quote-eligible** |
| Make an option visible, take it out, archive it | `status_changes` (below); nothing else changes `status` |
| Put an option under another Card, correct a wrongly attached alias | `sku.regroup`, `codes[].move_from` (below) |
| Old URL / old id to the new identity | `legacy` link + read by `legacy_slug` / `legacy_product_id` |
| New or changed attribute, filter, unit | `attribute_def` / `attribute_applicability` / `attribute_value` patch kinds |

## Guarantees
- **One transaction, one batch** (`m2:ingest:<label>`) for the whole package; any refusal rolls **everything** back and names `stage` (`shape`, `items`, `patch:N`, `constraint`), the zero-based row `seq` and the reason. Nothing is half-written.
- **Idempotent by exact key.** Replaying an applied package changes nothing. A row that repeats a key with a different payload is refused (`DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD`).
- **Audit and recovery.** Every changed row has its before-image in `change_log`; `m2-rollback` restores the latest batch exactly (items, values, content, media) and reopens its patches; the same package can then be applied again.
- **No bypass.** All database constraints, RLS and the least-privilege role stay in force; the lane only sends fixed statements. There is no raw SQL operation.

## Item row (new or existing evidenced item and official option)
| Field | Key / rule |
|---|---|
| `brand` | `TOTO` or `INAX` (uppercase), `market` defaults `VN` |
| `source` | optional evidence document, natural key (`url`, `content_sha256`). `authority` `manufacturer` → `kind` `product_page` or `catalogue_pdf`; `authority` `dpg_legacy` → `kind` `legacy_export` (the DPG website's own row). https `url`, 64-hex `content_sha256`, optional `captured_on`, `version`. A DPG-only item needs one: it is its evidence source |
| `product` (required) | Card, natural key `product_key`; `official_title`, `display_name`, `type48` (one of the 48 types), `kind` `item`, `set` or `part`, `lifecycle` (`current`, `not_seen`, `archived`) |
| `sku` | exact option, natural key `mfr_code` (no spaces, not `#PARENT`); `option_label`, `is_option`, `dimensions`, optional `regroup` |
| `codes` | extra codes of that option: `page_title`, `system_code`, `legacy_dpg` (an alias of the old DPG code). The option's own `mfr_code` is **always** its `primary` code (added for you; it can never take another role or move). `move_from` is described under Regroup |
| `legacy` | links of this option to its legacy DPG product row(s): `legacy_product_id`, `legacy_slug`, `match` (`exact`, `adapter_rule` = trusted; `review` = not trusted), `rule` (why they match). One trusted option per legacy row |

Rules the engine enforces: an **absent field keeps its current value** (a partial row never blanks data); a **new option is created `held`** (never listed, never priced, never shown) and an ingest row never changes `status`; an option cannot move to another Card without a named `regroup` (`SKU_MOVES_PRODUCT`); a code cannot move to another option without `move_from` (`CODE_BELONGS_TO_OTHER_SKU`); `kitchen_out_of_scope` is not creatable here; **prices are not item fields**: price, price history and voucher go only through the `commercial` patch (Owner decision D01: exact `expect` base, history kept, voucher below the price). Unknown price stays `Liên hệ báo giá`; never invent data or stock.

Typed attributes, content and media of the same package are the existing patch kinds (`attribute_value`, `content`, `media_meta`, and the dictionary kinds `attribute_def`, `attribute_applicability`); items are written first, then patches, then status changes, so patches resolve the items the same package creates and an activation is judged on everything the package wrote. A media row names its **source, rights, role, grade, hash, size, aspect** and, once the bytes are verified on the Bunny staging zone, its `storage_ref`; the public views return only verified delivery (see below).

## Exact option vs alias
- The **exact option** is `sku.mfr_code` (one row, unique per brand and market). Its code is `primary` forever; it is what a price, an activation and a read by `mfr_code` mean.
- An **alias** (`page_title`, `system_code`, `legacy_dpg`) is another spelling of the same option: it resolves to that ONE option and never creates a second one. Reading by any alias returns the exact option and says which code you used.
- Wrongly attached alias: write the row on the right option with `move_from` = the exact `mfr_code` it currently sits on. A different owner, or an identity code, is refused (`CODE_BELONGS_TO_OTHER_SKU`, `CODE_IS_OWNER_IDENTITY`). The before-image is in `change_log`; `m2-rollback` restores it.

## Production-only (DPG-only) items
Use when a product is on the DPG website but has no manufacturer page. The item row carries the accurate provenance: `source` = `dpg_legacy` / `legacy_export` and a `legacy` link to the legacy row, so the item is traceable to its old id and slug and a price can be attached (the `commercial` kind resolves the option through a **trusted** legacy link). Reuse the existing DPG image and document URLs by `media_meta` rows (`dpg_cdn` / `dpg_existing`). The item is created `held`. It is **not** blocked by missing manufacturer re-verification: business-allowed DPG-only items become `active` by the same objective rules as any other item. Confirmed discontinued: set `lifecycle` `archived` and `status_changes` `archived`; identity conflicts: `held` (reversible), never an invented identity.

## Held → active (D07): objective readiness, no per-item human gate
`status_changes` is a list of entries `{ brand, market?, mfr_code, to, reason }`, **one exact option each** (there is no "all" form and no sweep; a package without it never changes a status).
- `held` and `archived`: always allowed; the before-image is in `change_log`; an archived option returns through `held`.
- `active`: allowed only from `held`, and only if **every** blocker below is clear **after the package's own writes**; one blocker refuses the whole package with `NOT_READY:<BLOCKER>` and the row number, and nothing is kept (also not the items of the same package). The check also re-reads the real `public_option` view: the option must be listable with a deliverable image.

| Blocker | Rule that must hold (D07: exact identity, name, brand/SKU, group/type, valid main image, price or quote) |
|---|---|
| `LIFECYCLE_NOT_CURRENT`, `KIND_NOT_LISTABLE` | Card lifecycle `current`; kind `item` or `set` |
| `TYPE48_MISSING`, `NAME_MISSING` | a type of the 48 and a display or official name |
| `NO_MEDIA`, `NO_DELIVERABLE_IMAGE` | a photo that the public view can deliver: a verified Bunny zone object (`selected`) or a live DPG CDN image; an archive reference or a third-party hotlink does not count |
| `NO_EVIDENCE_SOURCE` | the Card has a `source` (manufacturer or `dpg_legacy`) |
| `ATTRIBUTE_CONFLICT` | no attribute value of the option or its Card is in state `conflict` |
| `LEGACY_LINK_UNRESOLVED` | an option whose only legacy link is `review` is an unresolved identity |

Price is **not** a blocker: a valid price makes the option buyable, no price makes it **quote-eligible** (`Liên hệ báo giá`). **Specifications, dimensions and essential values are not blockers either** (D07 correction, plan `test-ca-m2-d07-readiness`): an option with a name, a type, a deliverable main image, a trusted source and a current lifecycle is activatable and listable even with none of them; they stay completeness signals (`specs_any`, `essentials_ok`) that Admin can use to prioritise enrichment. Optional filters, extra content and a full gallery are enrichment and never block. `m2-item-read` returns `readiness: { blockers, activatable }` so the decision can be made before writing; `m2-ingest-check` runs the same package without keeping anything. Transitions: `archived` → `active` directly is refused (`STATUS_TRANSITION_NOT_ALLOWED`).

## Regroup and correction (no destructive ID moves)
- `sku.regroup: { from_product_key, reason }` moves an option to the Card of this item row. It is accepted only if `from_product_key` is the option's **current** Card (`REGROUP_FROM_MISMATCH` otherwise) and a `reason` (the evidence) is given. The option and its codes keep their ids; the old Card is **never deleted**; the change is one `sku` row update with its before-image; replaying the package is a no-op; `m2-rollback` undoes it. Card-level values, content and media stay on the Card they were written on.
- Group by evidence: only official finish or colour options share one Card; a different function, size or configuration stays a separate Card; an unresolved identity stays `held` (reversible).

## Old URLs, documents and reused assets
- **Mapping (D15):** every `legacy` link keeps the old `legacy_product_id` and `legacy_slug` against the exact option and Card (`brand`, `product_key`, `mfr_code`). `m2-item-read` with `legacy_slug` or `legacy_product_id` returns the new identity; this is data only, **no production routing**. The format of the new public URL is a Public-site decision: **UNKNOWN** (the key it derives from is stored).
- **Images and galleries:** `media_meta` rows with the exact existing DPG CDN URL (`dpg_cdn` / `dpg_existing`); nothing is copied. A live DPG image is deliverable as it is (`live_cdn`).
- **Documents and PDFs:** `media_meta` rows with `role` `technical` (drawings, spec sheets) or `description` (DPG description images) and the exact existing URL, `status` `candidate`. They are not returned by the public views (those return photos only) and are shown by `m2-item-read` with their URL; whether the Public site displays them is **UNKNOWN** (Public does not read `dpg_catalog` yet).

## Evolving the taxonomy and the attributes
- Move an item between the 48 types: a `product.type48` update (needs the page or legacy evidence); not a schema change.
- A 49th type, renaming or removing a type: needs Owner/PM approval and a reviewed release plan (it changes a check constraint = destructive step). **Not supported by ingest.**
- New attribute, filter or unit: `attribute_def` + `attribute_applicability` patch rows (enum values, `filterable`, unit); values by `attribute_value`.

## Measured contract (TEST, 2026-12-03)
- **Dictionary:** 17 attribute definitions, all SKU scope: `capacity_l`, `color_finish`, `diameter_mm`, `dimensions`, `flow_rate_l_min`, `flush_system`, `flush_volume`, `install_form` (enum), `material`, `mounting` (enum), `power_supply`, `rough_in_mm`, `seat_kind` (enum), `shower_function`, `water_pressure`, `water_type` (enum), `weight_kg`. Applicability: 51 rows, 10 `essential` (8 types) and 41 `display`. An enum value must be one of the dictionary values; a number carries the canonical unit; `known` needs a value, `unknown` and `conflict` carry none.
- **Essential values (required by type, `attribute_effective`):** 1,655 of 1,763 required values known or marked not applicable = **93.9%** (INAX 92.2%, TOTO 94.5%). Per attribute: `seat_kind` 100.0%, `install_form` 98.1%, `shower_function` 97.8%, `water_type` 95.5%, `mounting` 92.1%, `rough_in_mm` 91.5%, **`dimensions` 84.8%** (217 of 256: below 90% on its own; the aggregate meets the > 90% bar).
- **Taxonomy crosswalk (10 groups, 48 types):** 35 types have Cards; **13 have none**: T03.02, T03.03, T04.05, T06.02, T07.02, T08.08, T08.11, T08.12, T10.01, T10.03, T10.12, T10.14b, T10.14c. For all 13 the official wording of the type (taxonomy hints) matches **no Card** among the 1,409 Cards of both brands (T08.12: the two Cards that mention a bin are combined fixtures correctly typed T10.13 and T09), so they are classified **no offer observed** (absence of evidence, not proof of absence). **7 in-scope Cards have no type** (INAX `BFV-1403S-3C`, `BFV-3415T-9C`, `BFV-656S`; TOTO `TBW01002BA`, `TX10B`, `TX7`, `YH702`): classified **unresolved**, none assigned (DPG owns the taxonomy; assigning needs the official page evidence, then an item row with `product.type48`).
- **34 primary Cards have no option** (all TOTO, 21 `set`, 13 `item`; all have a source document and media, none has content): **unresolved**: an official option code is needed (create it with an item row) or the Card stays an accessory-only record. Nothing was fabricated.
- **Codes:** 1,748 `primary`, 420 `page_title`, 320 `legacy_dpg`. `series` and `relation` hold 0 rows.

## Public read contract (plan `test-ca-m2-public-read`)
`public_option` and `public_card` (the only objects `dpg_catalog_ro` can read) return an image only when it is deliverable: a verified object of the isolated Bunny zone as its CDN URL (`image_state` `delivered`) or a live DPG CDN image (`live_cdn`). An archive reference, a third-party hotlink or an unverified object is **never** returned; the option says `image_state: missing`. Provenance (source, rights, grade) stays in `dpg_catalog.media`. `image_sku_id` is the listable option the Card image comes from, so the Card image and its option agree. Held, archived, out-of-scope and not-ready items are not in either view.

## D07 readiness correction (plan `test-ca-m2-d07-readiness`)
One `create or replace` of `dpg_catalog.sku_readiness`: `data_ready` = current lifecycle, a listable kind, a valid type of the 48, a name and a main image. The 22 columns, the eligibility and public views, every grant and RLS are unchanged; the identity gate (`active`, not archived, in scope), the delivery rule (`image_state`), the evidence-source, conflict and legacy-link gates, and quote or price eligibility still apply. The ingest readiness (`READINESS_SQL`) and the listing view say the same thing, so an option that `m2-ingest-check` reports as activatable is exactly an option the public views list after activation.

## Series and relations (documented, DEFERRED: not on the pilot path)
- Tables exist, empty: `series` (`brand`, `name`, `official`, `evidence`) linked to Cards by `product_series`; `relation` (`kind` `compatible_with`, `configuration_of`, `part_of`, `paired_with`, `replaces`; one `from` and one `to`, each a SKU or a Card; `state` `verified` needs non-empty `evidence`) with the unique index `relation_uq`.
- Safe extension when data exists: add them as a patch kind through the existing engine (`KINDS` spec with its natural key, rows in a package, rollback by `change_log`); the reserved kind names `series` and `relation` already pass `patch_kind_check`, so no destructive DDL is needed. Do not write these tables by any other route. A relation is `candidate` until the official page is its evidence. Required by no pilot item; not built in this round.

## Not allowed
Production or any project other than TEST; Public site changes; a public or `anon` grant; sharing a database owner credential; disabling RLS; writing prices outside `commercial`; activating an item that fails a blocker or sweeping a status; inventing a code, spec, price, stock, claim or identity; deleting a Card, option or code; editing the private archive; routing old URLs in production.

## Operating rights and first run (Codex)
- The lane workflow accepts the actors `dongphugia-claude-agent[bot]` and `dongphugia-codex-agent[bot]` (`m3-test-catalogue-import.yml`), Agent Ops accepts `agent=codex` for it, and the Codex App identity has dispatched through Agent Ops before (`m6-production-sql-apply.yml`, runs 5 and 8): **static authorization PASS**. The lane holds the TEST credential; Codex holds none.
- **Step 0 of the Codex pilot** (read-only, writes nothing): dispatch `m2-item-read` with [item-read-legacy.example.json](examples/item-read-legacy.example.json) as `agent=codex` and post the run link. That one run is the first live proof of independent execution; until it exists it is **UNKNOWN** and only Codex can produce it.
