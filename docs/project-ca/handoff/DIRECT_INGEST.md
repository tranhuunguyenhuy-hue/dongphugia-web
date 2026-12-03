# Direct catalogue ingest (Foundation): read, create, update, validate, recover

Project CA ([#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618)), TEST project only (`dpg_catalog`). One short contract for the developer agents: what a row is, how to dry-run it, how to write it, how to read it back and how to undo it. Numbers below were **measured** on TEST on 2026-12-03 (read-only SQL); UNKNOWN is said where nothing was measured. Table and column meanings of the M1 contract stay in [DATA_DICTIONARY.md](DATA_DICTIONARY.md); the patch rows (values, content, media, commercial) in [M2_PATCH_PACKAGE.md](M2_PATCH_PACKAGE.md).

## The path (no PR, no CI, no per-item upload, no Owner approval for a data write)
1. Write a package (`catalogue-ingest/1`) or a read request (`catalogue-item-read/1`) as JSON. Executable examples: [ingest.example.json](examples/ingest.example.json), [item-read.example.json](examples/item-read.example.json) (synthetic `ZZ-EXAMPLE-*` codes, one TOTO and one INAX item).
2. `node scripts/catalogue-alignment/handoff/ingest-payload.mjs <file.json>` validates the shape and prints `payload_gz_b64` + `payload_sha256` (gzip + base64, at most 56,000 characters; split a larger package).
3. Dispatch the lane through Agent Ops as your own App (the lane holds the TEST SQL credential; you hold none):
   `gh api -X POST repos/<owner>/<repo>/actions/workflows/agent-ops.yml/dispatches -f ref=main -f inputs[agent]=<claude|codex> -f inputs[action]=dispatch -f inputs[workflow]=m3-test-catalogue-import.yml -f 'inputs_json={"approved_source_sha":"<main HEAD>","operation":"m2-ingest-check","uat_issue":"618","payload_gz_b64":"…","payload_sha256":"…"}'`
4. Operations (the run log prints counts, stages, reasons and ids, never row text): `m2-ingest-check` (every check and write runs, then everything is rolled back; `would_change`), `m2-ingest` (the same package for real), `m2-item-read` (exact items), `m2-rollback` (undo the latest batch). The run log ends with `CA_IMPORT status=PASS` and one JSON line (`status`: `validated`, `applied`, `read`); a refused package ends the run **failed** with `CA_IMPORT status=REJECTED` and the same JSON line carries the reasons.
5. Order that is always safe: `m2-ingest-check` → `m2-ingest` → `m2-item-read` → (replay `m2-ingest`: `noop: true`, no new batch) → only if wrong `m2-rollback`.

## Guarantees
- **One transaction, one batch** (`m2:ingest:<label>`) for the whole package; any refusal rolls **everything** back and names `stage` (`shape`, `items`, `patch:N`, `constraint`), the zero-based row `seq` and the reason. Nothing is half-written.
- **Idempotent by exact key.** Replaying an applied package changes nothing. A row that repeats a key with a different payload is refused (`DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD`).
- **Audit and recovery.** Every changed row has its before-image in `change_log`; `m2-rollback` restores the latest batch exactly (items, values, content, media) and reopens its patches; the same package can then be applied again.
- **No bypass.** All database constraints, RLS and the least-privilege role stay in force; the lane only sends fixed statements. There is no raw SQL operation.

## Item row (new or existing evidenced item and official option)
| Field | Key / rule |
|---|---|
| `brand` | `TOTO` or `INAX` (uppercase), `market` defaults `VN` |
| `source` | optional evidence document, natural key (`url`, `content_sha256`): `kind` `product_page` or `catalogue_pdf`, `authority` must be `manufacturer`, https `url`, 64-hex `content_sha256`, optional `captured_on`, `version` |
| `product` (required) | Card, natural key `product_key`; `official_title`, `display_name`, `type48` (one of the 48 types), `kind` `item`, `set` or `part`, `lifecycle` |
| `sku` | exact option, natural key `mfr_code` (no spaces, not `#PARENT`); `option_label`, `is_option`, `dimensions` |
| `codes` | extra codes of that option (`primary`, `page_title`, `system_code`); default is its `mfr_code` as `primary`. A code belongs to ONE option |

Rules the engine enforces: an **absent field keeps its current value** (a partial row never blanks data); a **new option is created `held`** (never listed, never priced, never shown) and `status` is never changed by ingest; an option cannot move to another Card (`SKU_MOVES_PRODUCT`); a code cannot move to another option (`CODE_BELONGS_TO_OTHER_SKU`); `kitchen_out_of_scope` and `legacy_dpg` codes are not creatable here; **prices are not item fields**: price, price history and voucher go only through the `commercial` patch (Owner decision D01: exact `expect` base, history kept, voucher below the price). Unknown price stays `Liên hệ báo giá`; never invent data or stock.

Typed attributes, content and media of the same package are the existing patch kinds (`attribute_value`, `content`, `media_meta`, and the dictionary kinds `attribute_def`, `attribute_applicability`); items are written first, so those patches resolve the items the same package creates. A media row names its **source, rights, role, grade, hash, size, aspect** and, once the bytes are verified on the Bunny staging zone, its `storage_ref`; the public views return only verified delivery (see below).

## Measured contract (TEST, 2026-12-03)
- **Dictionary:** 17 attribute definitions, all SKU scope: `capacity_l`, `color_finish`, `diameter_mm`, `dimensions`, `flow_rate_l_min`, `flush_system`, `flush_volume`, `install_form` (enum), `material`, `mounting` (enum), `power_supply`, `rough_in_mm`, `seat_kind` (enum), `shower_function`, `water_pressure`, `water_type` (enum), `weight_kg`. Applicability: 51 rows, 10 `essential` (8 types) and 41 `display`. An enum value must be one of the dictionary values; a number carries the canonical unit; `known` needs a value, `unknown` and `conflict` carry none.
- **Essential values (required by type, `attribute_effective`):** 1,655 of 1,763 required values known or marked not applicable = **93.9%** (INAX 92.2%, TOTO 94.5%). Per attribute: `seat_kind` 100.0%, `install_form` 98.1%, `shower_function` 97.8%, `water_type` 95.5%, `mounting` 92.1%, `rough_in_mm` 91.5%, **`dimensions` 84.8%** (217 of 256: below 90% on its own; the aggregate meets the > 90% bar).
- **Taxonomy crosswalk (10 groups, 48 types):** 35 types have Cards; **13 have none**: T03.02, T03.03, T04.05, T06.02, T07.02, T08.08, T08.11, T08.12, T10.01, T10.03, T10.12, T10.14b, T10.14c. For all 13 the official wording of the type (taxonomy hints) matches **no Card** among the 1,409 Cards of both brands (T08.12: the two Cards that mention a bin are combined fixtures correctly typed T10.13 and T09), so they are classified **no offer observed** (absence of evidence, not proof of absence). **7 in-scope Cards have no type** (INAX `BFV-1403S-3C`, `BFV-3415T-9C`, `BFV-656S`; TOTO `TBW01002BA`, `TX10B`, `TX7`, `YH702`): classified **unresolved**, none assigned (DPG owns the taxonomy; assigning needs the official page evidence, then an item row with `product.type48`).
- **34 primary Cards have no option** (all TOTO, 21 `set`, 13 `item`; all have a source document and media, none has content): **unresolved**: an official option code is needed (create it with an item row) or the Card stays an accessory-only record. Nothing was fabricated.
- **Codes:** 1,748 `primary`, 420 `page_title`, 320 `legacy_dpg`. `series` and `relation` hold 0 rows.

## Public read contract (plan `test-ca-m2-public-read`)
`public_option` and `public_card` (the only objects `dpg_catalog_ro` can read) return an image only when it is deliverable: a verified object of the isolated Bunny zone as its CDN URL (`image_state` `delivered`) or a live DPG CDN image (`live_cdn`). An archive reference, a third-party hotlink or an unverified object is **never** returned; the option says `image_state: missing`. Provenance (source, rights, grade) stays in `dpg_catalog.media`. `image_sku_id` is the listable option the Card image comes from, so the Card image and its option agree. Held, archived, out-of-scope and not-ready items are not in either view.

## Series and relations (documented, not populated)
- Tables exist, empty: `series` (`brand`, `name`, `official`, `evidence`) linked to Cards by `product_series`; `relation` (`kind` `compatible_with`, `configuration_of`, `part_of`, `paired_with`, `replaces`; one `from` and one `to`, each a SKU or a Card; `state` `verified` needs non-empty `evidence`) with the unique index `relation_uq`.
- Safe extension: add them as a patch kind through the existing engine (`KINDS` spec with its natural key, rows in a package, rollback by `change_log`); the reserved kind names `series` and `relation` already pass `patch_kind_check`, so no destructive DDL is needed. Do not write these tables by any other route. A relation is `candidate` until the official page is its evidence.

## Not allowed
Production or any project other than TEST; Public site changes; a public or `anon` grant; sharing a database owner credential; disabling RLS; writing prices outside `commercial`; activating an item (`held` to `active` is a separate decision after essential values, media and price are in); inventing a code, spec, price, stock or claim; editing the private archive.
