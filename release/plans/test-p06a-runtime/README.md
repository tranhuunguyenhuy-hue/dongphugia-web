# P06-A TEST runtime chain

This `test_only` plan records the P06-A TEST chain for the existing Public Hyperdrive login, the Admin API, and the combined Worker. It uses the same protected TEST and fixed Staging workflows as the other release plans; no SQL text, credential, URL, Production ref, or Worker name is supplied as a dispatch input.

The SQL step is a repeatable SET-only membership grant from `dpg_public_m3_test` to `dpg_catalog_runtime_test`. Both roles remain NOLOGIN/NOINHERIT; the runtime role can SET only to `dpg_catalog_ro`, whose SELECT grants are limited to `public_card`, `public_option`, and `public_code_lookup`. The precheck refuses wrong role state or direct reader/writer membership. Its rollback revokes only this membership. No Catalogue rows, schema objects, customer/order data, or Production resources are changed.

The plan covers the cumulative full-scope Function and SQL-lane tooling paths from the current Production source checkpoint through the P06-A candidate. It has no binding change and no Catalogue schema migration. The Admin API precedes the Worker; the Worker step runs the real protected TEST smoke. A new or changed plan must be reviewed with the P06-A PR, then executed on the exact `main` SHA through the existing protected lanes.
