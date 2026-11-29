-- DPG-47 E3 (#532) rollback = cleanup after the single audit (or on any STOP): login off, every grant revoked by its owner, role dropped.
-- Needs ROLLBACK-GO on the release issue. Idempotent guard: nothing to do if the role is already gone.
do $$
declare
  v_me text := current_user;
  o record;
  v_temp boolean;
begin
  if not exists (select 1 from pg_roles where rolname = 'dpg_audit_reader') then return; end if;
  execute 'alter role dpg_audit_reader nologin';
  for o in
    select 'table' as kind, n.nspname, c.relname, pg_get_userbyid(c.relowner) as owner
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('pg_catalog','information_schema') and c.relacl is not null
      and exists (select 1 from aclexplode(c.relacl) x where x.grantee = (select oid from pg_roles where rolname = 'dpg_audit_reader'))
    union all
    select 'schema', n.nspname, null, pg_get_userbyid(n.nspowner)
    from pg_namespace n where n.nspacl is not null
      and exists (select 1 from aclexplode(n.nspacl) x where x.grantee = (select oid from pg_roles where rolname = 'dpg_audit_reader'))
    order by 1 desc, 2, 3
  loop
    v_temp := o.owner <> v_me and not pg_has_role(v_me, o.owner, 'SET');
    if v_temp then execute format('grant %I to %I with inherit false, set true', o.owner, v_me); end if;
    if o.owner <> v_me then execute format('set local role %I', o.owner); end if;
    if o.kind = 'schema' then execute format('revoke all on schema %I from dpg_audit_reader', o.nspname);
    else execute format('revoke all on table %I.%I from dpg_audit_reader', o.nspname, o.relname); end if;
    if o.owner <> v_me then execute format('set local role %I', v_me); end if;
    if v_temp then execute format('revoke %I from %I', o.owner, v_me); end if;
  end loop;
  execute 'drop role dpg_audit_reader';
end
$$;
