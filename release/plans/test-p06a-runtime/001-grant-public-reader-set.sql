-- P06-A TEST only: this is a repeatable membership grant for the existing Public Hyperdrive login.
-- It cannot log in as the runtime role or inherit any Catalogue privilege.
GRANT dpg_catalog_runtime_test TO dpg_public_m3_test WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
