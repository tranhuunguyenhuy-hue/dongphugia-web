SELECT to_regclass('dpg_catalog.legacy_document') IS NULL AND to_regprocedure('dpg_catalog.read_public_documents(bigint[])') IS NULL AS ok;
