with ro as (select * from pg_roles where rolname = 'dpg_audit_reader'),
ns as (select oid, nspname from pg_namespace where nspname not in ('pg_catalog','information_schema') and nspname !~ '^pg_(toast|temp)'),
r as (select c.oid, c.relkind, n.nspname, c.relname from pg_class c join ns n on n.oid = c.relnamespace where c.relkind in ('r','p','v','m','f','S')),
approved(nspname, relname) as (values ('dpg_control','target_contract'), ('dpg_app','brands'), ('dpg_app','categories'), ('dpg_app','products'),
  ('dpg_app','product_source_mappings'), ('dpg_app','order_items'), ('dpg_app','quote_items'), ('dpg_commerce','order_lines'), ('dpg_commerce','quote_lines')),
readable as (select r.nspname, r.relname from r where (r.nspname like 'dpg\_%' or r.nspname in ('public','auth','storage'))
  and case when r.relkind = 'S' then has_sequence_privilege((select oid from ro), r.oid, 'SELECT') else has_any_column_privilege((select oid from ro), r.oid, 'SELECT') end)
select (select count(*) = 1 from ro)
  and (select not rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 1
          and array(select unnest(rolconfig) order by 1) = array['default_transaction_read_only=on', 'idle_in_transaction_session_timeout=30s', 'statement_timeout=15s'] from ro)
  and (select count(*) = 0 from pg_auth_members m where m.member = (select oid from ro))
  and (select count(*) = 9 from readable)
  and (select count(*) = 9 from readable x join approved a using (nspname, relname))
  and (select count(*) = 3 from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and has_schema_privilege((select oid from ro), n.oid, 'USAGE'))
  and not has_database_privilege((select oid from ro), current_database(), 'CREATE')
  and (select count(*) = 0 from ns where has_schema_privilege((select oid from ro), ns.oid, 'CREATE') or has_schema_privilege((select oid from ro), ns.oid, 'USAGE WITH GRANT OPTION'))
  and (select count(*) = 0 from r where case when r.relkind = 'S' then has_sequence_privilege((select oid from ro), r.oid, 'USAGE,UPDATE') or has_sequence_privilege((select oid from ro), r.oid, 'SELECT WITH GRANT OPTION')
          else has_table_privilege((select oid from ro), r.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_table_privilege((select oid from ro), r.oid, 'SELECT WITH GRANT OPTION')
            or has_any_column_privilege((select oid from ro), r.oid, 'INSERT,UPDATE,REFERENCES')
            or has_any_column_privilege((select oid from ro), r.oid, 'SELECT WITH GRANT OPTION')
            or case when current_setting('server_version_num')::int >= 170000 then has_table_privilege((select oid from ro), r.oid, 'MAINTAIN') else false end end)
  and (select count(*) = 0 from pg_proc p join ns on ns.oid = p.pronamespace where (ns.nspname like 'dpg\_%' or ns.nspname = 'public') and p.prosecdef
          and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and has_function_privilege((select oid from ro), p.oid, 'EXECUTE')) as ok
