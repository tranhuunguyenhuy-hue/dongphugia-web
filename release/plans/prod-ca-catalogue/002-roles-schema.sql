DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$-- Production Catalogue namespace: roles and schema. Additive only; no existing object is changed.
CREATE ROLE "dpg_catalog_ro" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE "dpg_catalog_runtime" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE "dpg_catalog_runtime" SET default_transaction_read_only = 'on';
CREATE ROLE "dpg_catalog_rw" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA dpg_catalog AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA dpg_catalog TO "dpg_catalog_rw";
GRANT USAGE ON SCHEMA dpg_catalog TO "dpg_catalog_ro";
GRANT dpg_catalog_ro TO dpg_catalog_runtime WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
$b$;
END $tm$;
