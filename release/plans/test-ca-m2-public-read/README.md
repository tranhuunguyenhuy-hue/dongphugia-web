# test-ca-m2-public-read (Project CA #618, Foundation, TEST only)

One additive step on the isolated TEST project, after `test-ca-m2-commercial`:

`public-read-and-identity`:
- `sku_brand_market_code_uq`: a unique index on `dpg_catalog.sku (brand, market, mfr_code)`, so an exact option is addressed by one key and the direct write path (`m2-ingest`) can upsert it idempotently. The guard refuses the step if a duplicate already exists.
- `create or replace` of `public_option` and `public_card` (columns appended, none removed or reordered): the image is now a **delivery decision**, never a raw `media.url`. A row whose bytes were verified on the isolated Bunny zone is returned as its CDN URL; a live DPG CDN URL is returned as it is; an archive reference, a third-party host or an unverified row is never returned as a customer image (`image_url` is null and `image_state` is `missing`; a delivered object reports `delivered`, a live DPG CDN image `live_cdn`). `image_sku_id` names the option the Card image comes from, so the Card and its representative option stay coherent. Views keep `security_barrier` and their grants (`dpg_catalog_ro` SELECT only).

No routine, no data change, no constraint dropped, nothing outside `dpg_catalog`. The rollback restores the previous view definitions and drops the index (restrictive: refused while a row relies on it). Applied by the TEST lane with the plan digest; no Production write.
