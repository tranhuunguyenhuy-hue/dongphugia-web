# test-ca-m2-commercial (Project CA #618, M2 D01, TEST only)

One additive step on the isolated TEST project, after `test-ca-m2-foundation`:

`commercial-history`: `dpg_catalog.price_version`, one row per commercial observation of an exact SKU (the legacy snapshot `dpg_hita` and each DPG website record `dpg_canonical`, with observation time, status, list / sale / price / voucher, reconciliation outcome, reason and whether it is the record the current price follows); RLS and the single `rw_all` policy. `dpg_catalog.price` keeps the CURRENT record of the SKU (a record that follows the DPG website carries the existing source value `dpg_manual`); before-images of every change go to `change_log`.

No routine, no data change, no constraint dropped, nothing outside `dpg_catalog`; the rollback is restrictive (refused while the history holds rows). Applied by the TEST lane with the plan digest; the data itself is written by the set-based `commercial` patch of the same lane (D01, Owner decision of 2026-12-02: latest valid website commercial record first, valid old data as fallback, history preserved, no Production write).
