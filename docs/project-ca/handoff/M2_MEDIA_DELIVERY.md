# M2 media delivery: storage, delivery path and sync of the 4:5 heroes on the existing Bunny staging zone

Project CA ([#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618)), TEST only. No new service, no new credential, no Production write, incremental budget $0. **Observed** = measured here; **ESTIMATE** = computed from observed sizes; **UNKNOWN** = needs the Owner's Bunny dashboard (agents hold no Bunny credential).

## What exists (observed)
- Bunny is the media provider ([PROJECT.md](../../PROJECT.md)). Pull zones `dpg-products.b-cdn.net` (Production, 191,580 objects at the M5 listing) and `dpg-media-staging.b-cdn.net` (the isolated TEST/Preview zone) both answer publicly; an absent object returns 404. Only the Preview Admin Worker holds the staging zone key (`ADMIN_PREVIEW_MEDIA_KEY`); the TEST lane holds none.
- Codex package media: 276 hero masters (PNG, transparent, 1,300 or 2,584 px, 119.1 MB in total) and 276 derivatives (WebP, 960 x 1200 = 4:5, transparent, 56.0 MB). 191 selected derivative rows (grades A/B/C) have only an archive reference today: **39.46 MB, mean 206.6 KB, largest 806 KB**, all under the 5 MiB media cap.
- TEST media rows that are `selected` photos: 1,728 point at third-party origins (vn.toto.com, INAX S3), 20 at the DPG CDN. The Public URL guard (`safeImage`) accepts only allow-listed hosts, so the 1,728 hotlinks cannot be shown on the site. 9,236 DPG candidate photos already sit on `dpg-products.b-cdn.net` and are displayable as they are.

## Storage layout and rules
- **Masters stay in the private archive** (system of record, versioned). They are never delivered.
- **Derivatives** go to the zone `dpg-media-staging` under a content-addressed, immutable key: `public/catalogue/v1/<sha256[0:2]>/<sha256>.<webp|png|jpg>` (same `public/` convention as the V1 media library). A replaced file can never be served under an old name.
- A media row keeps `url` as its **origin identity** (natural key, provenance, `archive://repo@commit/path`). `storage_ref` moves from `archive:<repo>@<commit>:<path>` to `bunny:dpg-media-staging:<key>` **only after the bytes are verified on the public CDN**. The display URL is derived: `https://<BUNNY_CDN_HOSTNAME>/<key>` (the V1 `deliveryUrl` pattern). A row whose `url` is already a live https image on an allow-listed CDN is displayable as it is and is never copied.

## Sync (three steps, all existing infrastructure)
1. **Build** (Claude, private): `node scripts/catalogue-alignment/handoff/build-media-upload-set.mjs --archive <clone> --package <package> --out <dir>` reads the pinned archive commit and re-verifies hash, size, format and geometry of every file; it writes `<dir>/public/…` plus `manifest.json` and an Owner instruction file. A missing or altered file stops the build. `--extra <commit>:<path prefix>` pre-positions every 4:5 WebP (960 x 1200) of a later archive commit, so the Owner uploads once even when new heroes are still being packaged: a file no row references is simply never used.
2. **Upload** (Owner): put the `public/` folder on the zone `dpg-media-staging` with the Bunny dashboard File Manager or FTP and the zone's own password (a Bunny feature the Owner already uses; nothing is shared with agents). Keep the folder structure. Upload the CONTENTS of the unzipped set (the `public/` folder), not the unzipped folder itself: the first TEST upload landed under `ca-media-upload-set-v2/`, one level deeper, so the lane accepts exactly that prefix (a one-entry allow-list in `m2-media-storage.mjs`, never an input) and records the key where each object was found; content addressing keeps this safe, because an object is accepted only where its type, size and sha256 verify.
3. **Verify and record** (Claude, no credential): `--verify-cdn` judges every object on the public CDN at any time (ok / missing / wrong type / too large / hash mismatch / error). The lane operation `m2-media-storage` does the same and, through the patch engine (manifest, one atomic batch, before-images, set-based rollback), moves exactly the verified rows; unverified rows stay on the archive. A replay changes nothing; `m2-status` reports `media_delivery` (cdn_zone / live_cdn / archive / external).

Locally proven on real bytes and the replayed TEST catalogue: 191 / 191 verified, replay no-op, rollback restores 191 rows exactly, forward recovery works, the six gates do not change (delivery is reported, not a new gate).

## Size and cost (Bunny price pages read 2026-12-02)
Storage Standard (HDD) $0.01/GB per region (two regions $0.02), Edge SSD $0.02/GB per region, $1 monthly minimum, free traffic from storage to the CDN; delivery Standard network Asia and Oceania $0.03/GB, Europe and North America $0.01/GB. The pages state no usage caps.

| Item | Size | Storage per month (ESTIMATE) |
|---|---|---|
| Phase 1: 191 selected heroes | 39.5 MB | $0.0004 (one HDD region) |
| All options, heroes as they are (1,748 SKUs x 206.6 KB) | ≈ 361 MB | ≈ $0.004 to $0.007 |
| Mirror of the 1,728 hotlinked manufacturer photos (audit: all unique manufacturer images ≈ 0.33 GB) | ≈ 0.33 GB | ≈ $0.003 |

Delivery: one hero view is 206.6 KB, so 1,000,000 views ≈ 206.6 GB ≈ $6.2 per month on the Asia rate. Real traffic is **UNKNOWN** (no CDN analytics). Measured lever (32-file sample, same pictures re-encoded as lossy WebP q80): 720 x 900 ≈ 22 KB and 480 x 600 ≈ 12 KB, about 10% and 5% of the current file; 1,000,000 listing views drop to ≈ $0.35. Not built: a visual check is needed first, and it is a later optimisation.

## Display (observed locally)
8 of 8 sampled derivatives load at 960 x 1200 and render in a 4:5 card with `object-fit: contain`, on white and on tinted backgrounds (transparent). The host guard of the Public runtime (`isStagingMediaHost`) accepts the delivery host only on the isolated staging Preview and never on Production. **The Public site does not read the `dpg_catalog` catalogue yet**, so end-to-end display on the website is UNKNOWN until a catalogue reader exists (Projects 05 and 06 are on HOLD; 04.1 is design only).

## Not decided here
Production delivery (needs its own zone and host policy and an Owner approval), the mirror of manufacturer photos (needs a rate-limited fetch from the manufacturer sites and the same upload step), smaller listing variants. Owner dashboard numbers still needed: size and file count of `dpg-media-staging` and `dpg-products`, 30-day bandwidth, current balance.
