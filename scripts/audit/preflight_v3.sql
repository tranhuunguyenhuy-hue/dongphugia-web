\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '30s';
SET LOCAL row_security = off;
-- P0 session: 10233 Q00 + two conjuncts (database = postgres, current_user = session_user) + server version for the PG17 MAINTAIN guard
select current_database() as db, current_user as role,
       current_setting('transaction_read_only') as ro,
       current_setting('server_version_num') as server_version_num,
       (select setting::int from pg_settings where name='statement_timeout' and unit='ms') as statement_ms,
       (select setting::int from pg_settings where name='lock_timeout' and unit='ms') as lock_ms,
       pg_database_size(current_database()) as db_bytes,
       coalesce(current_setting('transaction_read_only')='on'
         and current_setting('row_security')='off'
         and current_database()='postgres'
         and current_user=session_user
         and (select count(*)=0 from pg_roles where rolname in (current_user,session_user) and rolsuper)
         and (select setting::int between 1 and 15000 from pg_settings where name='statement_timeout' and unit='ms')
         and (select setting::int between 1 and 2000 from pg_settings where name='lock_timeout' and unit='ms')
         and (select count(*)=3 from pg_namespace where nspname in ('dpg_app','dpg_commerce','dpg_control')),false) as ok
\gset g0_
\if :g0_ok
\echo G0_PREFLIGHT_PASS :g0_db :g0_role :g0_ro :g0_server_version_num :g0_statement_ms :g0_lock_ms :g0_db_bytes
\else
\echo G0_PREFLIGHT_FAIL
ROLLBACK;
\quit
\endif
-- P1 positive unique Production target contract. Values only from reviewed source: supabase/commerce-v1/001_commerce_schema.sql and
-- 002_decommission_legacy.sql (production branch), supabase/migrations/20260827204635_leo539_security_boundary.sql (singleton +
-- ceiling), m4-production/001 + m5-production/001 guards (writes authorised). The TEST contract can never match (project/environment).
select count(*) = 1
   and count(*) filter (where to_jsonb(t)->>'project_name' = 'dongphugia-runtime'
                          and to_jsonb(t)->>'region' = 'ap-southeast-1'
                          and to_jsonb(t)->>'environment' = 'preview'
                          and to_jsonb(t)->>'hard_database_ceiling_bytes' in ('367001600', '419430400')
                          and to_jsonb(t)->>'production_writes_allowed' = 'true'
                          and to_jsonb(t)->>'singleton' = 'true') = 1 as ok,
       case when count(*) filter (where to_jsonb(t)->>'environment' = 'preview_synthetic'
                                     or to_jsonb(t)->>'project_name' = 'dongphugia-phase2-preview-290') > 0 then 'TEST_CONTRACT'
            when count(*) = 0 then 'NO_CONTRACT' when count(*) > 1 then 'NOT_UNIQUE' else 'MISMATCH' end as reason
from dpg_control.target_contract t
\gset tc_
\if :tc_ok
\echo G0_TARGET_PASS production_contract=exact
\else
\echo G0_TARGET_FAIL :tc_reason
ROLLBACK;
\quit
\endif
-- P2 exact brand mapping id 1 = TOTO, id 2 = INAX. Canonical source: supabase/prod-prep/470/003_runtime_order_quote_canonical.sql guard
-- (id, slug) in ((1,'toto'),(2,'inax')) (approved #470 release) + release/production-flags.json canonical_brands toto,inax. Each id is
-- checked against its own expected slug AND name; a swap is reported as SWAPPED and stops. Nothing is inferred by elimination.
select count(*) filter (where id = 1 and slug = 'toto' and lower(btrim(name)) = 'toto') = 1
   and count(*) filter (where id = 2 and slug = 'inax' and lower(btrim(name)) = 'inax') = 1
   and (select count(*) from dpg_app.brands x where x.slug in ('toto','inax') or lower(btrim(x.name)) in ('toto','inax')) = 2 as ok,
       case when count(*) filter (where id = 1 and (slug = 'inax' or lower(btrim(name)) = 'inax')) = 1
             and count(*) filter (where id = 2 and (slug = 'toto' or lower(btrim(name)) = 'toto')) = 1 then 'SWAPPED'
            when count(*) <> 2 then 'MISSING'
            when (select count(*) from dpg_app.brands x where x.slug in ('toto','inax') or lower(btrim(x.name)) in ('toto','inax')) <> 2 then 'DUPLICATE'
            else 'MISMATCH' end as reason
from dpg_app.brands where id in (1,2)
\gset brand_
\if :brand_ok
\echo G0_BRANDS_PASS 1=TOTO 2=INAX
\else
\echo G0_BRANDS_FAIL :brand_reason
ROLLBACK;
\quit
\endif
-- P3 the executing role itself is a least-privilege reader. Effective rights (incl. PUBLIC grants, PG17 MAINTAIN, grant options,
-- column/sequence rights) over every non-catalog schema: readable relations in the app/PII schemas (dpg_%, public, auth, storage) are
-- EXACTLY the nine approved ones; no write/MAINTAIN/grant option anywhere; no CREATE on any schema or the database; no SECURITY
-- DEFINER execute in dpg_% or public (trigger functions excluded: not directly callable); the role is a member of no role (no inherited or SET ROLE path; the creator's PG16+ ADMIN
-- membership in this role is not a path for this role). BYPASSRLS is required by row_security=off; its exposure is the accepted residual.
with ns as (select oid, nspname from pg_namespace where nspname not in ('pg_catalog','information_schema') and nspname !~ '^pg_(toast|temp)'),
r as (select c.oid, c.relkind, n.nspname, c.relname from pg_class c join ns n on n.oid = c.relnamespace where c.relkind in ('r','p','v','m','f','S')),
approved(nspname, relname) as (values ('dpg_control','target_contract'), ('dpg_app','brands'), ('dpg_app','categories'), ('dpg_app','products'),
  ('dpg_app','product_source_mappings'), ('dpg_app','order_items'), ('dpg_app','quote_items'), ('dpg_commerce','order_lines'), ('dpg_commerce','quote_lines')),
readable as (select r.nspname, r.relname from r where (r.nspname like 'dpg\_%' or r.nspname in ('public','auth','storage'))
  and case when r.relkind = 'S' then has_sequence_privilege(r.oid, 'SELECT') else has_any_column_privilege(r.oid, 'SELECT') end)
select r0.rolbypassrls and not r0.rolsuper and not r0.rolcreaterole and not r0.rolcreatedb and not r0.rolreplication
   and (select count(*) from pg_auth_members m where m.member = r0.oid) = 0
   and (select count(*) from readable) = 9
   and (select count(*) from readable x join approved a using (nspname, relname)) = 9
   and not has_database_privilege(current_database(), 'CREATE')
   and (select count(*) from ns where has_schema_privilege(ns.oid, 'CREATE') or has_schema_privilege(ns.oid, 'USAGE WITH GRANT OPTION')) = 0
   and (select count(*) from r where case when r.relkind = 'S' then has_sequence_privilege(r.oid, 'USAGE,UPDATE') or has_sequence_privilege(r.oid, 'SELECT WITH GRANT OPTION')
          else has_table_privilege(r.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_table_privilege(r.oid, 'SELECT WITH GRANT OPTION')
            or has_any_column_privilege(r.oid, 'INSERT,UPDATE,REFERENCES')
            or has_any_column_privilege(r.oid, 'SELECT WITH GRANT OPTION')
            or case when current_setting('server_version_num')::int >= 170000 then has_table_privilege(r.oid, 'MAINTAIN') else false end end) = 0
   and (select count(*) from pg_proc p join ns on ns.oid = p.pronamespace where (ns.nspname like 'dpg\_%' or ns.nspname = 'public') and p.prosecdef
          and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and has_function_privilege(p.oid, 'EXECUTE')) = 0 as ok
from pg_roles r0 where r0.rolname = current_user
\gset self_
\if :self_ok
\echo G0_SELF_LEAST_PRIVILEGE_PASS
\else
\echo G0_SELF_LEAST_PRIVILEGE_FAIL
ROLLBACK;
\quit
\endif
