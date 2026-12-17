-- #695 · Run through the protected release plan. The isolated rehearsal uses the same grants.
grant usage on schema dpg_catalog to dpg_backup_reader;
grant select on all tables in schema dpg_catalog to dpg_backup_reader;
grant select on all sequences in schema dpg_catalog to dpg_backup_reader;
