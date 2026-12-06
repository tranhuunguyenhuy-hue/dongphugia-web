-- P06-A TEST-only rollback. This removes only the SET membership from the existing TEST Public login.
REVOKE dpg_catalog_runtime_test FROM dpg_public_m3_test;
