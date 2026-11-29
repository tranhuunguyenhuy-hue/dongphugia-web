-- DPG-47 E3 (#532): temporary dedicated audit reader. NOLOGIN, BYPASSRLS (accepted residual, 10487), NOINHERIT, member of no role,
-- connection limit 1, read-only defaults; USAGE on dpg_app/dpg_commerce/dpg_control and SELECT on exactly nine relations. No
-- password, no login: enabling login is a separate Owner credential action; the role is dropped by the rollback after the audit.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
  with approved(nspname, relname) as (values ('dpg_control','target_contract'), ('dpg_app','brands'), ('dpg_app','categories'), ('dpg_app','products'),
    ('dpg_app','product_source_mappings'), ('dpg_app','order_items'), ('dpg_app','quote_items'), ('dpg_commerce','order_lines'), ('dpg_commerce','quote_lines')),
  rel as (select a.nspname, a.relname, c.relowner from approved a join pg_namespace n on n.nspname = a.nspname join pg_class c on c.relnamespace = n.oid and c.relname = a.relname and c.relkind in ('r','p')),
  own as (select relowner as owner from rel union select n.nspowner from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control')),
  tc as (select count(*) as n,
    count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-runtime' and to_jsonb(t)->>'region' = 'ap-southeast-1' and to_jsonb(t)->>'environment' = 'preview'
                       and to_jsonb(t)->>'hard_database_ceiling_bytes' = '367001600' and to_jsonb(t)->>'production_writes_allowed' = 'true') as production,
    count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-phase2-preview-290' and to_jsonb(t)->>'environment' = 'preview_synthetic'
                       and to_jsonb(t)->>'production_writes_allowed' = 'false' and to_jsonb(t)->>'production_data_allowed' = 'false') as test
    from dpg_control.target_contract t)
  select (select n = 1 and production + test = 1 from tc)
    and not exists (select 1 from pg_roles r where r.rolname = 'dpg_audit_reader')
    and (select count(*) = 9 from rel)
    and (select r.rolcreaterole and r.rolbypassrls and not r.rolsuper from pg_roles r where r.rolname = current_user)
    and (select bool_and(pg_has_role(current_user, own.owner, 'SET') or pg_has_role(current_user, own.owner, 'MEMBER WITH ADMIN OPTION')) from own)
    and (select count(*) = 3 from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control')) as ok
) q);
-- 2) the role (the executing operator receives the PG16+ creator ADMIN membership in it; that is no privilege path FOR this role)
create role dpg_audit_reader nologin bypassrls nosuperuser nocreatedb nocreaterole noreplication noinherit connection limit 1;
alter role dpg_audit_reader set default_transaction_read_only = on;
alter role dpg_audit_reader set statement_timeout = '15s';
alter role dpg_audit_reader set idle_in_transaction_session_timeout = '30s';
-- 3) grants as each object's actual owner (precedent: supabase/m5-production/001 and commerce-v1/001). A temporary membership in an
--    owner role is taken only where the operator has ADMIN but no SET, and revoked again in this transaction.
do $$
declare
  v_me text := current_user;
  o record;
  v_temp boolean;
begin
  for o in
    select 'schema' as kind, n.nspname, null::text as relname, pg_get_userbyid(n.nspowner) as owner
    from pg_namespace n where n.nspname in ('dpg_app', 'dpg_commerce', 'dpg_control')
    union all
    select 'table', a.nspname, a.relname, pg_get_userbyid(c.relowner)
    from (values ('dpg_control','target_contract'), ('dpg_app','brands'), ('dpg_app','categories'), ('dpg_app','products'),
                 ('dpg_app','product_source_mappings'), ('dpg_app','order_items'), ('dpg_app','quote_items'),
                 ('dpg_commerce','order_lines'), ('dpg_commerce','quote_lines')) a(nspname, relname)
    join pg_namespace n on n.nspname = a.nspname join pg_class c on c.relnamespace = n.oid and c.relname = a.relname
    order by 1, 2, 3
  loop
    v_temp := o.owner <> v_me and not pg_has_role(v_me, o.owner, 'SET');
    if v_temp then execute format('grant %I to %I with inherit false, set true', o.owner, v_me); end if;
    if o.owner <> v_me then execute format('set local role %I', o.owner); end if;
    if o.kind = 'schema' then execute format('grant usage on schema %I to dpg_audit_reader', o.nspname);
    else execute format('grant select on table %I.%I to dpg_audit_reader', o.nspname, o.relname); end if;
    if o.owner <> v_me then execute format('set local role %I', v_me); end if;
    if v_temp then execute format('revoke %I from %I', o.owner, v_me); end if;
  end loop;
end
$$;
