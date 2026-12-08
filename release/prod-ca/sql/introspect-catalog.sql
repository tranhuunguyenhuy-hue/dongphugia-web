-- READ-ONLY introspection of schema dpg_catalog (run on the pinned TEST project). Returns one jsonb document.
-- Used by scripts/release/prod-ca/build-schema.mjs to generate the Production DDL; no data rows are read.
select jsonb_build_object(
  'schema', (select jsonb_build_object('owner', pg_get_userbyid(n.nspowner), 'acl', n.nspacl::text) from pg_namespace n where n.nspname = 'dpg_catalog'),
  'roles', (select coalesce(jsonb_agg(jsonb_build_object('name', r.rolname, 'login', r.rolcanlogin, 'inherit', r.rolinherit, 'super', r.rolsuper, 'createrole', r.rolcreaterole,
      'createdb', r.rolcreatedb, 'replication', r.rolreplication, 'bypassrls', r.rolbypassrls, 'connlimit', r.rolconnlimit, 'config', r.rolconfig) order by r.rolname), '[]')
      from pg_roles r where r.rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime_test')),
  'tables', (select coalesce(jsonb_agg(jsonb_build_object(
      'name', c.relname, 'owner', pg_get_userbyid(c.relowner), 'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity, 'acl', c.relacl::text, 'options', c.reloptions,
      'columns', (select jsonb_agg(jsonb_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'notnull', a.attnotnull, 'identity', a.attidentity::text,
          'generated', a.attgenerated::text, 'default', pg_get_expr(d.adbin, d.adrelid), 'collation', case when a.attcollation <> t.typcollation then (select collname from pg_collation where oid = a.attcollation) end) order by a.attnum)
        from pg_attribute a join pg_type t on t.oid = a.atttypid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
      'constraints', (select coalesce(jsonb_agg(jsonb_build_object('name', k.conname, 'type', k.contype::text, 'def', pg_get_constraintdef(k.oid), 'deferrable', k.condeferrable) order by (k.contype = 'f'), k.conname), '[]')
        from pg_constraint k where k.conrelid = c.oid),
      'indexes', (select coalesce(jsonb_agg(jsonb_build_object('name', ic.relname, 'def', pg_get_indexdef(i.indexrelid)) order by ic.relname), '[]')
        from pg_index i join pg_class ic on ic.oid = i.indexrelid where i.indrelid = c.oid and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.conrelid = c.oid)),
      'policies', (select coalesce(jsonb_agg(jsonb_build_object('name', p.policyname, 'cmd', p.cmd, 'permissive', p.permissive, 'roles', p.roles, 'qual', p.qual, 'check', p.with_check) order by p.policyname), '[]')
        from pg_policies p where p.schemaname = 'dpg_catalog' and p.tablename = c.relname),
      'triggers', (select coalesce(jsonb_agg(pg_get_triggerdef(tg.oid) order by tg.tgname), '[]') from pg_trigger tg where tg.tgrelid = c.oid and not tg.tgisinternal)
    ) order by c.relname), '[]')
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r'),
  'sequences', (select coalesce(jsonb_agg(jsonb_build_object('name', c.relname, 'acl', c.relacl::text, 'type', format_type(s.seqtypid, null), 'start', s.seqstart, 'incr', s.seqincrement, 'min', s.seqmin, 'max', s.seqmax,
      'cache', s.seqcache, 'cycle', s.seqcycle, 'owned_by', (select d.refobjid::regclass::text || '.' || (select attname from pg_attribute where attrelid = d.refobjid and attnum = d.refobjsubid) from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i') and d.classid = 'pg_class'::regclass limit 1)) order by c.relname), '[]')
    from pg_class c join pg_sequence s on s.seqrelid = c.oid where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'S'),
  'views', (select coalesce(jsonb_agg(jsonb_build_object('name', c.relname, 'owner', pg_get_userbyid(c.relowner), 'acl', c.relacl::text, 'options', c.reloptions, 'def', pg_get_viewdef(c.oid, true),
      'deps', (select coalesce(jsonb_agg(distinct dc.relname), '[]') from pg_depend d join pg_rewrite rw on rw.oid = d.objid join pg_class dc on dc.oid = d.refobjid
          where rw.ev_class = c.oid and d.refobjid <> c.oid and dc.relnamespace = 'dpg_catalog'::regnamespace)) order by c.relname), '[]')
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'v'),
  'functions', (select coalesce(jsonb_agg(jsonb_build_object('name', p.proname, 'args', pg_get_function_identity_arguments(p.oid), 'acl', p.proacl::text, 'owner', pg_get_userbyid(p.proowner), 'def', pg_get_functiondef(p.oid)) order by p.proname, pg_get_function_identity_arguments(p.oid)), '[]')
    from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace and p.prokind in ('f', 'p')),
  'types', (select coalesce(jsonb_agg(jsonb_build_object('name', t.typname, 'kind', t.typtype::text) order by t.typname), '[]')
    from pg_type t where t.typnamespace = 'dpg_catalog'::regnamespace and t.typtype in ('e', 'd') ),
  'default_acl', (select coalesce(jsonb_agg(d.defaclacl::text), '[]') from pg_default_acl d where d.defaclnamespace = 'dpg_catalog'::regnamespace)
) as doc
