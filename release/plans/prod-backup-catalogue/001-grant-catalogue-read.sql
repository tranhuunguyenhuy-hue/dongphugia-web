-- #695 · Run through the protected release plan. The isolated rehearsal uses the same grants.
-- The protected TEST chain may lack the Production login. Rehearse with a marked NOLOGIN role.
do $rehearsal$
begin
  if to_regrole('dpg_backup_reader') is null and exists (
    select 1 from dpg_control.target_contract t
    where (to_jsonb(t)->>'project_name', to_jsonb(t)->>'environment') in (
      ('dongphugia-phase2-preview-290', 'preview_synthetic'), ('dpg-release-ci', 'ci_synthetic')
    )
      and to_jsonb(t)->>'production_data_allowed' = 'false'
      and to_jsonb(t)->>'production_writes_allowed' = 'false'
  ) then
    create role dpg_backup_reader nologin noinherit bypassrls connection limit 2;
    comment on role dpg_backup_reader is 'R03 Catalogue backup TEST stand-in';
  end if;
end $rehearsal$;
grant usage on schema dpg_catalog to dpg_backup_reader;
grant select on all tables in schema dpg_catalog to dpg_backup_reader;
grant select on all sequences in schema dpg_catalog to dpg_backup_reader;
