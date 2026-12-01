with s(n) as (values ('dpg_app'), ('dpg_commerce'), ('dpg_control')),
rd as (select r.oid, r.rolcanlogin, r.rolbypassrls, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolinherit, r.rolconnlimit from pg_roles r where r.rolname = 'dpg_backup_reader'),
reach as (select x.oid from pg_roles x where x.oid <> (select oid from rd) and coalesce(pg_has_role((select oid from rd), x.oid, 'MEMBER'), false)),
rel as (select c.oid, c.relkind, n.nspname from pg_class c join pg_namespace n on n.oid = c.relnamespace join s on s.n = n.nspname where c.relkind in ('r','p','v','m','S','f'))
select s.n as schema_name,
       (select count(*) from rd) as reader_exists,
       (select (rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2) from rd) as reader_attributes_match_001,
       (select count(*) from pg_namespace x where x.nspname = s.n) as schema_exists,
       coalesce(has_schema_privilege((select oid from rd), s.n, 'USAGE'), false) as reader_schema_usage,
       coalesce(has_schema_privilege((select oid from rd), s.n, 'CREATE'), false) as reader_schema_create,
       coalesce(has_schema_privilege((select oid from rd), s.n, 'USAGE WITH GRANT OPTION,CREATE WITH GRANT OPTION'), false) as reader_schema_grant_option,
       (select count(*) from rel where rel.nspname = s.n and rel.relkind <> 'S') as relations,
       (select count(*) from rel where rel.nspname = s.n and rel.relkind = 'S') as sequences,
       (select count(*) from rel where rel.nspname = s.n and case when rel.relkind <> 'S' then not coalesce(has_table_privilege((select oid from rd), rel.oid, 'SELECT'), false) else false end) as relations_missing_select,
       (select count(*) from rel where rel.nspname = s.n and case when rel.relkind = 'S' then not coalesce(has_sequence_privilege((select oid from rd), rel.oid, 'SELECT'), false) else false end) as sequences_missing_select,
       (select count(*) from rel where rel.nspname = s.n and case when rel.relkind <> 'S' then (coalesce(has_table_privilege((select oid from rd), rel.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), false)
              or coalesce(has_any_column_privilege((select oid from rd), rel.oid, 'INSERT,UPDATE,REFERENCES'), false)
              or case when current_setting('server_version_num')::int >= 170000 then coalesce(has_table_privilege((select oid from rd), rel.oid, 'MAINTAIN'), false) else false end) else false end) as relations_writable_incl_maintain,
       (select count(*) from rel where rel.nspname = s.n and case when rel.relkind = 'S' then coalesce(has_sequence_privilege((select oid from rd), rel.oid, 'USAGE,UPDATE'), false) else false end) as sequences_mutable,
       (select count(*) from rel where rel.nspname = s.n and case when rel.relkind = 'S' then coalesce(has_sequence_privilege((select oid from rd), rel.oid, 'SELECT WITH GRANT OPTION,USAGE WITH GRANT OPTION,UPDATE WITH GRANT OPTION'), false)
              else coalesce(has_table_privilege((select oid from rd), rel.oid, 'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,DELETE WITH GRANT OPTION,TRUNCATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION,TRIGGER WITH GRANT OPTION'), false)
                or coalesce(has_any_column_privilege((select oid from rd), rel.oid, 'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION'), false) end) as effective_grant_options,
       (select count(*) from pg_proc p join pg_namespace pn on pn.oid = p.pronamespace where pn.nspname = s.n and p.prosecdef and coalesce(has_function_privilege((select oid from rd), p.oid, 'EXECUTE'), false)) as secdef_execute,
       (select count(*) from pg_auth_members m where m.member = (select oid from rd)) as reader_memberships,
       (select count(*) from reach) as reachable_roles,
       (select count(*) from reach cross join rel where rel.nspname = s.n and case when rel.relkind = 'S' then coalesce(has_sequence_privilege(reach.oid, rel.oid, 'USAGE,UPDATE'), false)
              else coalesce(has_table_privilege(reach.oid, rel.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), false) or coalesce(has_any_column_privilege(reach.oid, rel.oid, 'INSERT,UPDATE,REFERENCES'), false)
                or case when current_setting('server_version_num')::int >= 170000 then coalesce(has_table_privilege(reach.oid, rel.oid, 'MAINTAIN'), false) else false end end)
        + (select count(*) from reach where coalesce(has_schema_privilege(reach.oid, s.n, 'CREATE'), false)) as reachable_role_write_paths,
       count(*) over () as total_rows
from s
order by s.n
limit 4
