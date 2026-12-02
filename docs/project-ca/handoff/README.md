# Project CA — evidence handoff for a future Codex enrichment workstream

Issue [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618) · Claude (manual session) · 2026-12-02 ICT · **status: PARTIAL** (package built and checksummed; private payload location not yet verified for Codex — see Access).

Packages the **existing** M0 evidence once, so that Codex can later propose catalogue enrichment without touching Claude's M1 work. Nothing here was re-crawled; no hosted system, credential, spend or recipient was involved. Claude owns the schema, importer, Admin/API, TEST writes and integration. Codex is read-only: proposals go to a distinct branch or artifact area in the [output contract](OUTPUT_CONTRACT.md) format, and Claude decides what is accepted. No Production change, no automatic agent launch, D08 stays off.

## What is where

| Location | Content | Sensitivity |
|---|---|---|
| This folder (public repo) | [data dictionary](DATA_DICTIONARY.md), [output contract](OUTPUT_CONTRACT.md), [`HANDOFF_MANIFEST.json`](HANDOFF_MANIFEST.json) (counts and sha256 of every payload file), `examples/` (five tiny sanitized samples, two real Cards), the builder and validator in `scripts/catalogue-alignment/handoff/` | public, no payload |
| Private bundle `ca-handoff-bundle.tar.gz` (669,194 bytes, sha256 `92ab4389a77752fa0487f75cb1ee2ead63968785226b0a6629988fa2ab85b2f1`; Claude-side round trip PASS: extracted, five payload checksums equal the manifest, validator accepted a one-line proposal against the extracted `items.jsonl`) | `items.jsonl` (1,409 Cards with 1,748 options), `images.jsonl` (15,302 URL records), `documents.jsonl` (11,034), `pdf-only-leads.jsonl` (593), `quality-queue.jsonl` (1,383), `MANIFEST.json` | private: derived from DPG's read-only exports and the cached official pages; **never** commit it or paste it into GitHub |

References, not copies: image and document files stay where they are (manufacturer sites, DPG CDN); the bundle holds URLs, roles, flags and checksums of what was measured. Raw HTML, PDFs, media files and DPG price values are not in the bundle (a DPG price appears only as `dpg_price_available` + basis).

## Baseline recalculated from the current catalogue

Definition (the `sku_eligibility.data_ready` view of the M1 plan `test-ca-m1-catalogue`): active, current, item/set, 48-type assigned, name, a real manufacturer or DPG image, spec lines or dimensions, and the type's essential facts stated by the official page or by the exactly matched DPG row. Parts (T10), held and placeholder-only Cards are not ready.

| | Count |
|---|---|
| Cards in scope / out of scope (kitchen) | 1,383 / 26 |
| Ready (rule) | **1,142** |
| **Not ready** (earlier estimate ~238) | **241** (TOTO 179 · INAX 62) |
| …enrichable blockers (essential fact missing 163 option gaps, no spec lines 19) | 101 Cards |
| …needs a taxonomy decision (7, PM) | 7 |
| …part Cards needing their own review (D12) | 80 |
| …identity problems (ambiguous glaze code 16, code conflict 5, placeholder-only 34) — not enrichment | 53 |

The 3-Card difference to the earlier 1,145 is the added "spec lines or dimensions" rule. **PDF-only leads: 593** (TOTO 288, INAX 305), not the earlier 616: catalogue codes that now resolve to a listing code or a DPG alias are no longer leads (TOTO −23). Optional gaps (description, dimensions, no reusable DPG price) are listed per Card and never block.

## Access and receipt test (honest status)

* The only private shared location named in the project, the `dongphugia-governance-archive` repository, could not be attached from Claude's session (the attach request was denied), so a repository route is **UNKNOWN/unavailable** here. No new credential, service or copy was created to work around it.
* The bundle exists in Claude's session workspace. The smallest zero-cost route is Owner-mediated: the Owner (who can open Claude's session files) places `ca-handoff-bundle.tar.gz` into the Codex workspace or the private archive. After the TEST load (M1) `dpg_catalog` is the second read-only route.
* **Receipt test (Codex, read-only):** extract the archive, then `sha256sum items.jsonl images.jsonl documents.jsonl pdf-only-leads.jsonl quality-queue.jsonl` and compare with `HANDOFF_MANIFEST.json`; run `node scripts/catalogue-alignment/handoff/validate-proposals.mjs --items items.jsonl --proposals <file>` on a one-line proposal. Report the result on #618. Until then Codex access is **UNKNOWN**, not claimed.

## Rebuild (Claude only)

`node scripts/catalogue-alignment/handoff/build-handoff.mjs --pg <local catalogue db> --evidence <official-*.jsonl dir> --mfr-media … --dpg-images … --dpg-docs … --measured … --out <private dir> --public docs/project-ca/handoff` — deterministic (same inputs, same checksums). The M1 data load will supersede this snapshot; the stable keys stay the same.
