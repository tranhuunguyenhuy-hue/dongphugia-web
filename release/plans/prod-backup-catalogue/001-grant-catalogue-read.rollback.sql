revoke select on all sequences in schema dpg_catalog from dpg_backup_reader;
revoke select on all tables in schema dpg_catalog from dpg_backup_reader;
revoke usage on schema dpg_catalog from dpg_backup_reader;
do $rehearsal$
begin
  if shobj_description(to_regrole('dpg_backup_reader'), 'pg_authid') = 'R03 Catalogue backup TEST stand-in'
    and exists (
    select 1 from dpg_control.target_contract t
    where (to_jsonb(t)->>'project_name', to_jsonb(t)->>'environment') in (
      ('dongphugia-phase2-preview-290', 'preview_synthetic'), ('dpg-release-ci', 'ci_synthetic')
    )
      and to_jsonb(t)->>'production_data_allowed' = 'false'
      and to_jsonb(t)->>'production_writes_allowed' = 'false'
  ) then
    drop role dpg_backup_reader;
  end if;
end $rehearsal$;
