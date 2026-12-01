-- #597 R-B1 rollback: revoke exactly what the forward SQL granted (as dpg_commerce_owner), and on TEST/CI drop the marked stand-in.
-- Production keeps dpg_backup_reader itself (it predates this plan: supabase/m5-production/001). Idempotent. Afterwards the plan
-- precheck must hold again (checked by the lane in the same transaction). Note: once the backup scope v2 is live, rolling this
-- back makes the scheduled backup fail closed; revert the scope first.
do $$
declare
  v_me text := current_user;
  v_temp boolean := not pg_has_role(current_user, 'dpg_commerce_owner', 'SET');
begin
  if not exists (select 1 from pg_roles where rolname = 'dpg_backup_reader') then return; end if;
  if v_temp then execute format('grant dpg_commerce_owner to %I with inherit false, set true', v_me); end if;
  execute 'set local role dpg_commerce_owner';
  execute 'alter default privileges for role dpg_commerce_owner in schema dpg_commerce revoke select on tables from dpg_backup_reader';
  execute 'alter default privileges for role dpg_commerce_owner in schema dpg_commerce revoke select on sequences from dpg_backup_reader';
  execute 'revoke all on all sequences in schema dpg_commerce from dpg_backup_reader';
  execute 'revoke all on all tables in schema dpg_commerce from dpg_backup_reader';
  execute 'revoke all on schema dpg_commerce from dpg_backup_reader';
  execute format('set local role %I', v_me);
  if v_temp then execute format('revoke dpg_commerce_owner from %I', v_me); end if;
  if shobj_description((select oid from pg_roles where rolname = 'dpg_backup_reader'), 'pg_authid') = 'dpg-backup-reader test stand-in (#597 R-B1); never on Production'
     and exists (select 1 from dpg_control.target_contract t where to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false'
                   and to_jsonb(t)->>'project_name' in ('dongphugia-phase2-preview-290', 'dpg-release-ci')) then
    execute 'drop role dpg_backup_reader';
  end if;
end
$$;
