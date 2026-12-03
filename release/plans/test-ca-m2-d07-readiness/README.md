# test-ca-m2-d07-readiness (Project CA #618, Foundation R3, TEST only)

One reversible step on the isolated TEST project, after `test-ca-m2-public-read`:

`d07-readiness`:
- `create or replace` of `dpg_catalog.sku_readiness`, the single place where "data ready" is defined for listing eligibility. The 22 columns (names, types, order) are unchanged, so `sku_eligibility`, `public_option`, `public_card`, `public_code_lookup` and every grant stay as they are.
- `data_ready` now means exactly: current lifecycle, a listable kind (`item`/`set`), a valid type48, a name and a main image (media). Optional specifications, dimensions and the essentials check are **completeness signals, not per-item publication or activation blockers** (Owner-approved correction of UPC-D07). `specs_any`, `essentials_ok` and `essentials_ok_with_dpg` remain as informational columns.
- Unchanged and still enforced: exact identity (`sku_eligibility.identity_blocked`: only an `active`, non-archived, in-scope option can be listed), the delivery rule of `public_option` (`image_state`), conflict / evidence-source / legacy-link gates of the ingest readiness, price or independent quote eligibility, exceptions, RLS and permissions, commercial history.

No table, no data, no routine, nothing outside `dpg_catalog`. The rollback restores the previous definition exactly (`create or replace`). Applied by the TEST lane with the plan digest; no Production write.
