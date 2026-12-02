# M2 patch package (`dpg-ca-patches/1`): the private route for Codex and bulk data

M2 data that must not live in GitHub (Codex content, attribute proposals, media metadata, a larger legacy export) travels as ONE gzip of this JSON, uploaded by the Owner through the authenticated Admin page (**Danh mục hãng**, the same file chooser and chunk store as the M1 bundle; the page shows the upload id and the sha256). Claude then runs the TEST lane (`m2-stage-upload`, pinned by upload id and sha256), which stages each patch without changing the catalogue; `m2-apply-patch` applies one patch by id as ONE atomic batch with before-images, and `m2-rollback` undoes the latest batch. Nothing is applied by staging, and a patch with an unresolved key, a wrong type or a constraint violation is rejected as a whole with its reasons.

```json
{"schema":"dpg-ca-patches/1","patches":[{"kind":"content","producer":"codex","version":"e03/1","label":"content-batch-1","rows":[{"key":{…},"payload":{…}}]}]}
```

`kind` is one of `content`, `attribute_value`, `attribute_def`, `attribute_applicability` (`voucher` is Claude-only; there is **no** price, code, brand, stock or status kind, ever). `producer` is `claude` or `codex`; `version` and `label` name the batch (a changed manifest is a new patch; the same manifest applied twice changes nothing). Keys are exact: brand `TOTO|INAX`, optional `market` (default `VN`), and the stable `mfr_code` (a SKU) or `product_key` (a Card) from the handoff bundle. An unknown key rejects the patch, a key is never guessed or fuzzy matched.

| kind | key | payload |
|---|---|---|
| `attribute_value` | SKU: `brand, mfr_code, attribute_key, source`; Card: `brand, product_key, attribute_key, source` | `state` (`known` needs a value; `unknown` and `conflict` carry none), one of `value_text` / `value_num` + `value_unit` / `value_json` + `value_unit` typed by the dictionary entry (an enum value must be one of its verified values; numbers are in the canonical unit), `raw_text` (the manufacturer's own wording), `evidence` (`url`, `doc_page`, `quote` of 3-240 characters copied from the source, `retrieved_on`) |
| `content` | `brand, product_key` | `title` (8-160), `short_description` (20-400), `long_description` (80-4000), `highlights` (1-8 strings), `selection_guide`, `install_guide` (≤1500), `seo_title` (10-70), `seo_description` (50-170), `image_alt` (object), `status` (`draft` · `approved` · `rejected`; `approved` needs title, short and long description, SEO title and SEO description), `authored_by`, `evidence` |

Sources of `attribute_value`, in precedence order: `official_pdf` > `official_page` > `editorial_verified` > `dpg_legacy`. A Codex row carries `editorial_verified` with its quote; Claude re-validates the quote against the source and records PASS / FAIL per row, and only accepted rows are applied (rejected ones keep their reason). The dictionary of attribute keys, types, units and enum values is `supabase/functions/_shared/catalogue/attributes.mjs`; the essential attributes per 48-type are data (`attribute_applicability`), not code.

Content rules (Owner decisions, unchanged): edited Vietnamese in DPG's own words; manufacturer facts only as stated by the manufacturer; no invented spec, price, stock, certification or claim; nothing copied from a different finish or configuration. Media metadata (`media_meta`: kind, hero grade A/B/C, derivative link, sha256, size, alpha, aspect, storage reference) is added to the engine when the first Codex media manifest is delivered, because its natural key and the 4:5 Listing derivative rule must be taken from that manifest, not guessed.

Privacy: the package stays private (the Owner's upload and the TEST project only; never GitHub, chat or the repository). The lane prints counts, ids and manifest hashes only.
