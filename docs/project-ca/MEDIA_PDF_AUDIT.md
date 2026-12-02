# Project CA — media and PDF audit: DPG vs manufacturer, and option C

Issue [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618) · Owner decision [7327899546](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618#issuecomment-7327899546) · PR #620 · Claude, manual session · 2026-12-02 ICT.
Scope: read-only and local. Cached official pages, a read-only export of DPG `product_images` / `product_documents`, and a seeded sample of files. No Production write, no new credential, no spend, no asset deleted. Aggregates: [`media-audit-summary.json`](media-audit-summary.json).

**Observed** = counted on the full denominator, or measured on the sampled files. **ESTIMATE** = extrapolated from a sample.
Denominator (same items on both sides): **1,371 DPG rows ↔ 1,369 exact sellable codes** (TOTO 1,000 · INAX 371; exact-code 1,051 + documented-convention 320 links; 1,272 items/sets + 99 parts). Files measured: 100 stratified items, 390 files (61.7 MB), plus 24 newer TOTO images.

## Verdict on option C

**C is better for INAX, and for exactness and rights on both brands. It is not better for TOTO resolution on the 2024 image batch. Recommendation: C with gated exceptions** — manufacturer media for each Card and finish option (plus drawings and PDFs), DPG images kept as exceptions where the manufacturer image is missing or clearly worse, nothing deleted.

| | INAX (371 items) | TOTO (1,000 items) |
|---|---|---|
| Primary photo resolution (observed, sample) | manufacturer **median 1,300 px**, 96% ≥1,000 px; DPG median 1,000 px, 60% ≥1,000 px | manufacturer **median 600 px**, 16% ≥1,000 px; DPG median 1,000 px, 76% ≥1,000 px |
| Same item, larger file | manufacturer 25 · equal 16 · DPG 2 (of 43) | manufacturer 7 · equal 8 · DPG 35 (of 50) |
| Identical file on both sides | **15 of 43** (DPG already holds the manufacturer file) | 0 of 50 |
| Background | 100% transparent PNG | 96% white or transparent (DPG 98%) |
| Exactness | exact code per page | finish options: **407 of 434** have their own option image; 27 only the default finish. DPG's primary for faucets/showers is a **multi-finish composite with a colour legend** (9 of 12 rows viewed), not finish-exact |
| Items without a usable photo | manufacturer 36 (20 are "no image available", 16 none) · DPG 5 | 0 · 0 |
| Verdict | **C** (10% DPG exceptions) | **C for exactness; resolution gated** (see below) |

TOTO resolution depends on upload date: **80% of matched TOTO items use the 2024 batch (7% ≥1,000 px, n=45)**; the 18% uploaded 2025–26 are ≥1,000 px for 92% (n=24).

## Same-denominator comparison (observed, all 1,371 items)

| | Manufacturer pages | DPG existing |
|---|---|---|
| Product photos per item, unique, excluding drawings / placeholders / shared banners: mean · median | **1.29 · 1** (TOTO 1.42 · 1; INAX 0.94 · 1) | **7.88 · 6** (TOTO 8.56 · 7; INAX 6.04 · 5) |
| Unique photo files over the 1,371 items | 1,145 (+372 drawings, +599 description images) | 6,449 (+719 drawings) |
| Items with at least one photo | 1,335 (97%) | 1,366 (99.6%) |
| Items with a technical drawing | 476 (35%; TOTO 27%, INAX 57%) | 1,010 (74%; TOTO 76%, INAX 66%) |
| Real / lifestyle photos | none on the official pages | 382 items (28%) — **showroom shots, some with price tags visible** |
| Unrelated shared image on the item (e.g. a colour-chart banner used by 511 rows) | 0 | 244 items (18%) |
| Photo URLs shared by several items (series-level reuse) | 162 of 1,145 (14%) | 1,166 of 6,449 (18%) |

Reading: DPG has far more images, but a large part is series-level, showroom or shared non-product content. The manufacturer set is small, exact and clean. Visual review of 18 item rows: **no watermark or overlay on the primary image of either source** (not exhaustive). Manufacturer images carry wide margins (product fills a median 27–34% of the canvas vs 50% for DPG), so both sources need trimming and fitting into the 4:3 frame by a derivative step.

DPG rows never to import as product media: the placeholder "đang cập nhật hình ảnh" (433 legacy rows, none on matched items) and the shared colour-chart banner (511 rows).

## PDF and documents (observed, 1,371 items)

| Items with at least one core document (spec, installation, manual, CAD) | Manufacturer | DPG |
|---|---|---|
| All | **1,173 (86%)** | 1,053 (77%) |
| TOTO | 920 | 946 |
| INAX | **253 (68%)** | 107 (29%) |

By type (items that have it, manufacturer vs DPG): spec sheet 1,080 vs 1,005 · installation 1,134 vs 995 · user manual 880 vs 917 · CAD 2D 1,057 vs 885 · **CAD 3D 183 vs 502** (TOTO publishes only 14 3D files).

- **Hosting.** **99% of DPG's document links (4,375 of 4,417) point to `cdn.hita.com.vn`**, a third-party seller; only 38 are on DPG's CDN. TOTO publishes all 4,883 document links on its own site (2,190 unique PDF/DWG). INAX uses Google Drive (711) and Box (217): 930 usable links in 1,740 slots, **810 slots (47%) are empty**.
- **Currency.** For TOTO documents comparable by name, 964 DPG copies are the same revision, 277 have no revision in the name, **35 are older**.
- **Not item documents.** DPG attaches a generic accessory catalogue to 1,367 rows and a spare-part retail price list to 426 rows (2 and 3 matched items): exclude from per-item document sets.
- **Link health (sample).** TOTO 58 of 59 sampled files respond, 1 is 404.

## Storage, CDN and transfer (ESTIMATE unless stated)

| Item | Estimate |
|---|---|
| All unique manufacturer images (TOTO 1,702 files, INAX 997), originals | **≈ 0.33 GB** (TOTO ≈ 94 MB [81–106], INAX ≈ 239 MB [185–294]) |
| DPG's existing images for these rows | 15,256 files, ≈ 2.3 GB (sample mean 150 KB). Adding the manufacturer set is ≈ +14% |
| TOTO documents if mirrored in full | ≈ 1.9 GB (spec 0.30, installation 0.52, manual 0.48, CAD 0.56; heavy-tailed, n=59). Spec sheets only ≈ 0.3 GB |
| INAX documents | link-only (Drive/Box); bulk mirroring is not possible without per-file access |
| Transfer | **UNKNOWN**: no CDN analytics access. INAX originals are heavy (mean 515 KB per primary PNG), so serve resized WebP derivatives |

Within the $0 budget as far as storage is concerned. The plan limits of the existing Bunny storage zone are **UNKNOWN** (agents hold no Bunny credential). Reuse: the repository already has a media library (`src/lib/media/v1`: Cloudflare Images transform to WebP and the Bunny store used by Admin uploads); no new service.

## Recommended media policy (option C with gated exceptions)

1. **Card and option images:** manufacturer, matched to the exact code. Each finish option uses its own manufacturer image; where only the default-finish image exists (27 option codes), keep the item but flag `not exact` for review.
2. **DPG exceptions** (kept, recorded with reason): (a) manufacturer image missing or "no image available" — INAX 36 items; (b) manufacturer image under 800 px, item has no finish options, and the DPG primary is ≥1,000 px — about 16% of TOTO items and none of INAX in the sample (n=50 each, **ESTIMATE**); (c) drawings missing on the manufacturer side.
3. **TOTO items at ~600 px without a better DPG image** (about two thirds in the sample): accept for Cards and listing, and treat the PDP as upgradeable. A higher-resolution image pack from the TOTO channel would remove this; it is optional, not a blocker.
4. **Never import:** placeholder pictures, the shared colour-chart banner, showroom photos with visible price tags (hold for review).
5. **Documents:** link to the manufacturer file (TOTO: `vn.toto.com`); mirror only what is published and needed. Keep DPG's existing document rows and CAD 3D links (no deletion), flagged `third-party hosted`; do not use Hita-hosted links for new items when a manufacturer file exists. INAX: store the Drive/Box link as link-only.
6. **Mapping and provenance preserved:** every media row keeps `origin_url`, source, role, exact-option flag and status; old DPG assets stay untouched. The prototype target already carries `rights` (`manufacturer_authorized` per the Owner decision, `dpg_existing` for DPG's own), `role` and `status` (placeholders `excluded`, not deleted); 35 local tests pass.

## Correction to my previous report

The earlier "917 → 1,145 minimum-ready Cards if manufacturer images may be used" counted 20 INAX **placeholder** images as manufacturer images. Corrected (observed): Cards ready with a real manufacturer image **1,125** (TOTO 787, INAX 338); with DPG images **917** (TOTO 576, INAX 341); **1,145** with manufacturer images plus DPG exceptions (the 20 placeholder-only INAX Cards use DPG's image). No ready Card lacks media. Media is no longer a readiness blocker; the remaining blockers are missing essential facts (TOTO shower function 77, water type 56, INAX rough-in 120, covered for matched items by DPG specs), 29 placeholder-only pages and held codes.

## Limits and UNKNOWN

Watermark check is visual on 18 rows, not exhaustive. File measurements are a sample (100 items); the TOTO 2025–26 share rests on 24 images. PDF contents were not opened (links, sizes and names only). DPG's images were migrated from Hita; their rights were **not** re-certified here, and the Owner confirmation covers manufacturer media. Bunny plan limits and transfer volume are UNKNOWN. Hosted validation of the media pipeline is M1.

## Reproduce

```sh
node scripts/catalogue-alignment/media/build-manufacturer-media.mjs --cache "$OUT" --out mfr_media.json
python3 -I scripts/catalogue-alignment/media/audit_media.py --mfr mfr_media.json --images dpg_images.json --docs dpg_docs.json --matched matched.tsv
python3 -I scripts/catalogue-alignment/media/sample_media.py plan|fetch|measure ...   # seeded sample, sequential, >= 1.2 s per manufacturer request
python3 -I scripts/catalogue-alignment/media/analyze_sample.py --plan plan.json --measured measured.json --inventory mfr_media.json
```
