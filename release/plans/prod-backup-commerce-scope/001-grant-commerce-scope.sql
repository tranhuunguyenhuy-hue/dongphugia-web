-- #597 R-B1 (historical DPG-42 / #523): let the existing least-privilege backup login read dpg_commerce, so the scheduled encrypted
-- backup can cover orders, quotes and events. Grants ONLY, made as the owner dpg_commerce_owner: USAGE on the schema, SELECT on its
-- tables and sequences (SELECT on a sequence reads its state for pg_dump; it cannot call nextval/setval), default SELECT for future
-- tables/sequences of dpg_commerce_owner. No DML, column write, CREATE, sequence USAGE/UPDATE, EXECUTE, grant option or membership;
-- the reader's LOGIN/BYPASSRLS/read-only/connection limit/statement_timeout are unchanged. Every non-reader ACL entry in
-- dpg_commerce must be identical afterwards (checked in this transaction). Content equals the reviewed #523 002 script, rewritten
-- for the #511 plan lane (no psql meta-commands, no transaction control).
-- TEST/CI only: the TEST project never received supabase/m5-production/001, so a NOLOGIN stand-in with the 001 attributes and a
-- marker comment is created there for the rehearsal. It can never be created on Production (target contract), and the rollback
-- drops only that marked stand-in.

-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
  with tc as (
    select count(*) as n,
      count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-runtime' and to_jsonb(t)->>'region' = 'ap-southeast-1' and to_jsonb(t)->>'environment' = 'preview'
                         and to_jsonb(t)->>'hard_database_ceiling_bytes' = '367001600' and to_jsonb(t)->>'production_writes_allowed' = 'true') as production,
      count(*) filter (where to_jsonb(t)->>'project_name' in ('dongphugia-phase2-preview-290', 'dpg-release-ci')
                         and to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false') as nonprod
    from dpg_control.target_contract t),
  own as (select oid from pg_roles where rolname = 'dpg_commerce_owner'),
  rd as (select r.*, shobj_description(r.oid, 'pg_authid') as marker from pg_roles r where r.rolname = 'dpg_backup_reader'),
  nsp as (select oid, nspowner, nspacl from pg_namespace where nspname = 'dpg_commerce'),
  rel as (select c.oid, c.relname, c.relkind, c.relowner, c.relacl from pg_class c where c.relnamespace = (select oid from nsp) and c.relkind in ('r','p','v','m','S','f')),
  attr as (select (select n = 1 and production + nonprod = 1 from tc) as one_target, (select production = 1 from tc) as is_production)
  select (select one_target from attr)
    and (select count(*) = 1 from own)
    and (select not rolcanlogin and not rolsuper and not rolbypassrls from pg_roles where oid = (select oid from own))
    and (select count(*) = 1 from nsp) and (select nspowner = (select oid from own) from nsp)
    and (select count(*) = 0 from rel where relowner <> (select oid from own))
    and (select count(*) = 0 from pg_proc p where p.pronamespace = (select oid from nsp) and p.proowner <> (select oid from own))
    and (select count(*) filter (where relkind = 'r') = 6 and count(*) filter (where relkind = 'S') = 5 and count(*) filter (where relkind not in ('r','S')) = 0 from rel)
    and (select count(*) = 6 from rel where relkind = 'r' and relname in ('orders','order_lines','quotes','quote_lines','events','rate_buckets'))
    and (pg_has_role(current_user, 'dpg_commerce_owner', 'SET') or pg_has_role(current_user, 'dpg_commerce_owner', 'MEMBER WITH ADMIN OPTION'))
    and case when (select is_production from attr) then
          (select count(*) = 1 from rd)
          and coalesce((select rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                          and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
        else
          (select count(*) = 0 from rd)
          or coalesce((select marker = 'dpg-backup-reader test stand-in (#597 R-B1); never on Production' and not rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole
                          and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
                          and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'statement_timeout=15min'] from rd), false)
        end
    and (select count(*) = 0 from pg_auth_members m where m.member = (select oid from rd))
    and (select count(*) = 0 from nsp cross join lateral aclexplode(coalesce(nsp.nspacl, acldefault('n', nsp.nspowner))) a where a.grantee = (select oid from rd))
    and (select count(*) = 0 from rel cross join lateral aclexplode(rel.relacl) a where a.grantee = (select oid from rd))
    and (select count(*) = 0 from pg_attribute att join rel on rel.oid = att.attrelid cross join lateral aclexplode(att.attacl) a where att.attacl is not null and a.grantee = (select oid from rd))
    and (select count(*) = 0 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = (select oid from nsp) and a.grantee = (select oid from rd))
    and (select count(*) = 0 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclnamespace = (select oid from nsp) and a.grantee = (select oid from rd))
    and not coalesce(has_schema_privilege((select oid from rd), 'dpg_commerce', 'USAGE'), false)
    and not coalesce(has_schema_privilege((select oid from rd), 'dpg_commerce', 'CREATE'), false) as ok
) q);

-- 2) TEST/CI stand-in (never on Production: the target contract decides; on Production the reader must already exist, step 1)
do $$
begin
  if exists (select 1 from dpg_control.target_contract t where to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false'
               and to_jsonb(t)->>'project_name' in ('dongphugia-phase2-preview-290', 'dpg-release-ci'))
     and not exists (select 1 from pg_roles where rolname = 'dpg_backup_reader') then
    execute 'create role dpg_backup_reader nologin bypassrls nosuperuser nocreatedb nocreaterole noreplication noinherit connection limit 2';
    execute 'alter role dpg_backup_reader set default_transaction_read_only = on';
    execute 'alter role dpg_backup_reader set statement_timeout = ''15min''';
    execute 'comment on role dpg_backup_reader is ''dpg-backup-reader test stand-in (#597 R-B1); never on Production''';
  end if;
end
$$;

-- 3) grants as dpg_commerce_owner (temporary SET membership only where the operator has ADMIN but no SET; revoked in this
--    transaction), with a before/after fingerprint of every non-reader ACL entry in dpg_commerce and of the operator's memberships
do $$
declare
  v_me text := current_user;
  v_reader oid := (select oid from pg_roles where rolname = 'dpg_backup_reader');
  v_temp boolean := not pg_has_role(current_user, 'dpg_commerce_owner', 'SET');
  v_before text;
  v_after text;
  v_members_before text;
  v_members_after text;
  v_sql constant text := $q$
    select coalesce(md5(string_agg(x, '|' order by x)), '') from (
      select 'rel:' || c.oid::regclass::text || ':' || a.grantee || ':' || a.grantor || ':' || a.privilege_type || ':' || a.is_grantable as x
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        cross join lateral aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end::"char", c.relowner))) a
        where n.nspname = 'dpg_commerce' and a.grantee <> $1
      union all select 'col:' || att.attrelid::regclass::text || '.' || att.attname || ':' || a.grantee || ':' || a.grantor || ':' || a.privilege_type || ':' || a.is_grantable
        from pg_attribute att join pg_class c on c.oid = att.attrelid join pg_namespace n on n.oid = c.relnamespace cross join lateral aclexplode(att.attacl) a
        where n.nspname = 'dpg_commerce' and att.attacl is not null and a.grantee <> $1
      union all select 'fn:' || p.oid::regprocedure::text || ':' || a.grantee || ':' || a.grantor || ':' || a.privilege_type || ':' || a.is_grantable
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where n.nspname = 'dpg_commerce' and a.grantee <> $1
      union all select 'nsp:' || a.grantee || ':' || a.grantor || ':' || a.privilege_type || ':' || a.is_grantable
        from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a where n.nspname = 'dpg_commerce' and a.grantee <> $1
      union all select 'def:' || d.defaclrole::text || ':' || d.defaclobjtype::text || ':' || a.grantee || ':' || a.grantor || ':' || a.privilege_type || ':' || a.is_grantable
        from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace cross join lateral aclexplode(d.defaclacl) a where n.nspname = 'dpg_commerce' and a.grantee <> $1
    ) s $q$;
  v_members constant text := $q$
    select coalesce(md5(string_agg(m.roleid || ':' || m.member || ':' || m.grantor || ':' || m.admin_option || ':' || m.inherit_option || ':' || m.set_option, '|' order by 1)), '')
    from pg_auth_members m where m.member in ((select oid from pg_roles where rolname = current_user), $1) $q$;
begin
  if v_reader is null then raise exception 'R_B1_GUARD: dpg_backup_reader missing'; end if;
  execute v_sql into v_before using v_reader;
  execute v_members into v_members_before using v_reader;
  if v_temp then execute format('grant dpg_commerce_owner to %I with inherit false, set true', v_me); end if;
  execute 'set local role dpg_commerce_owner';
  execute 'grant usage on schema dpg_commerce to dpg_backup_reader';
  execute 'grant select on all tables in schema dpg_commerce to dpg_backup_reader';
  execute 'grant select on all sequences in schema dpg_commerce to dpg_backup_reader';
  execute 'alter default privileges for role dpg_commerce_owner in schema dpg_commerce grant select on tables to dpg_backup_reader';
  execute 'alter default privileges for role dpg_commerce_owner in schema dpg_commerce grant select on sequences to dpg_backup_reader';
  execute format('set local role %I', v_me);
  if v_temp then execute format('revoke dpg_commerce_owner from %I', v_me); end if;
  execute v_sql into v_after using v_reader;
  execute v_members into v_members_after using v_reader;
  if v_after is distinct from v_before then raise exception 'R_B1_VERIFY: a non-reader ACL entry in dpg_commerce changed'; end if;
  if v_members_after is distinct from v_members_before then raise exception 'R_B1_VERIFY: operator or reader role memberships changed'; end if;
end
$$;
