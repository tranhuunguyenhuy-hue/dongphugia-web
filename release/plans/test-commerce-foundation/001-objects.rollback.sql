-- DRAFT rollback (needs its own approval, TEST only): the schema is new and owns nothing referenced elsewhere, so the whole namespace and its two roles go.
-- Customer RFQ rows in TEST are synthetic; nothing outside dpg_txn is touched. A code rollback never restores SQL: this step is the SQL rollback.
drop schema dpg_txn cascade;
drop role dpg_txn_intake;
drop role dpg_txn_staff;
