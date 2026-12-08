select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then ((with fp as (select component, count(*)::int as item_count, md5(coalesce(string_agg(item, '|' order by item), '')) as digest from (
  select 'tables' as component, c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity || ':' || c.relforcerowsecurity || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x where x.grantee <> c.relowner) as item
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r'
  union all
  select 'columns', c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraints', c.relname || ':' || k.conname || ':' || k.contype::text || ':' || regexp_replace(pg_get_constraintdef(k.oid), '[()[:space:]]', '', 'g')
    from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'dpg_catalog'::regnamespace
  union all
  select 'indexes', ic.relname || ':' || regexp_replace(pg_get_indexdef(i.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', 'CREATE \1INDEX ')
    from pg_index i join pg_class ic on ic.oid = i.indexrelid where ic.relnamespace = 'dpg_catalog'::regnamespace
  union all
  select 'views', c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.reloptions::text, '') || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x where x.grantee <> c.relowner) || ':' || md5(regexp_replace(pg_get_viewdef(c.oid), '[()[:space:]]', '', 'g'))
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'v'
  union all
  select 'functions', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef || ':' || p.provolatile::text || ':' || coalesce(p.proconfig::text, '') || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee <> p.proowner) || ':' || md5(p.prosrc)
    from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace
  union all
  select 'sequences', c.relname || ':' || format_type(s.seqtypid, null) || ':' || s.seqstart || ':' || s.seqincrement || ':' || s.seqmin || ':' || s.seqmax || ':' || s.seqcache || ':' || s.seqcycle || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) x where x.grantee <> c.relowner)
    from pg_class c join pg_sequence s on s.seqrelid = c.oid where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'S'
  union all
  select 'policies', tablename || ':' || policyname || ':' || cmd || ':' || permissive || ':' || roles::text || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies where schemaname = 'dpg_catalog'
  union all
  select 'schema', n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) x where x.grantee <> n.nspowner) from pg_namespace n where n.nspname = 'dpg_catalog'
) f group by component order by component)
  select (select count(*) from fp join (values ('columns', 'c81c5135ae27e1c1e579f5d47a8f0372', 259), ('constraints', '045cd6607eeb21dfb032ebd298bdb6fb', 201), ('indexes', '626b818b061ed9e922aa9ea61f8e034e', 55), ('policies', '7dbbfcda82e89a5107ea1e1ac0947c75', 25), ('sequences', '3204fd3cf8a026f38eda5e813cb14280', 17), ('tables', '2475eebc55401eca13ed541bb5ed407d', 29)) v(component, digest, items) on v.component = fp.component and v.digest = fp.digest and v.items = fp.item_count) = 6)
  and (select count(*) from dpg_catalog."brand") = 2
  and (select count(*) from dpg_catalog."import_batch") = 159
  and (select count(*) from dpg_catalog."source_document") = 6420
  and (select count(*) from dpg_catalog."attribute_def") = 26
  and (select count(*) from dpg_catalog."attribute_applicability") = 67
  and (select count(*) from dpg_catalog."product") = 6420
  and (select count(*) from dpg_catalog."sku") = 6887
  and (select count(*) from dpg_catalog."code") = 7627
  and (select count(*) from dpg_catalog."code_conflict") = 6
  and (select count(*) from dpg_catalog."price") = 4624
  and (select count(*) from dpg_catalog."price_version") = 7192
  and (select count(*) from dpg_catalog."voucher") = 1090
  and (select count(*) from dpg_catalog."relation") = 2563
  and (select count(*) from dpg_catalog."legacy_link") = 6539
  and (select count(*) from dpg_catalog."exception") = 67
  and (select count(*) from dpg_catalog."eligibility_exception") = 0
  and (select count(*) from dpg_catalog."series") = 0
  and (select count(*) from dpg_catalog."product_series") = 0
  and (select count(*) from dpg_catalog."media") = 38640
  and (select count(*) from dpg_catalog."attribute_value") = 17401
  and (select count(*) from dpg_catalog."content") = 4031
  and (select count(*) from dpg_catalog."legacy_content_public") = 3388
  and (select count(*) from dpg_catalog."legacy_document") = 16205
  and (select count(*) from dpg_catalog."legacy_url_inventory") = 6019) else ((with fp as (select component, count(*)::int as item_count, md5(coalesce(string_agg(item, '|' order by item), '')) as digest from (
  select 'tables' as component, c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity || ':' || c.relforcerowsecurity || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x where x.grantee <> c.relowner) as item
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r'
  union all
  select 'columns', c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraints', c.relname || ':' || k.conname || ':' || k.contype::text || ':' || regexp_replace(pg_get_constraintdef(k.oid), '[()[:space:]]', '', 'g')
    from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'dpg_catalog'::regnamespace
  union all
  select 'indexes', ic.relname || ':' || regexp_replace(pg_get_indexdef(i.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', 'CREATE \1INDEX ')
    from pg_index i join pg_class ic on ic.oid = i.indexrelid where ic.relnamespace = 'dpg_catalog'::regnamespace
  union all
  select 'views', c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.reloptions::text, '') || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x where x.grantee <> c.relowner) || ':' || md5(regexp_replace(pg_get_viewdef(c.oid), '[()[:space:]]', '', 'g'))
    from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'v'
  union all
  select 'functions', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef || ':' || p.provolatile::text || ':' || coalesce(p.proconfig::text, '') || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee <> p.proowner) || ':' || md5(p.prosrc)
    from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace
  union all
  select 'sequences', c.relname || ':' || format_type(s.seqtypid, null) || ':' || s.seqstart || ':' || s.seqincrement || ':' || s.seqmin || ':' || s.seqmax || ':' || s.seqcache || ':' || s.seqcycle || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) x where x.grantee <> c.relowner)
    from pg_class c join pg_sequence s on s.seqrelid = c.oid where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'S'
  union all
  select 'policies', tablename || ':' || policyname || ':' || cmd || ':' || permissive || ':' || roles::text || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies where schemaname = 'dpg_catalog'
  union all
  select 'schema', n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || (select coalesce(string_agg(case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end || '=' || x.privilege_type || case when x.is_grantable then '*' else '' end, ',' order by case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, x.privilege_type), '') from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) x where x.grantee <> n.nspowner) from pg_namespace n where n.nspname = 'dpg_catalog'
) f group by component order by component)
  select (select count(*) from fp join (values ('columns', 'c81c5135ae27e1c1e579f5d47a8f0372', 259), ('constraints', '045cd6607eeb21dfb032ebd298bdb6fb', 201), ('indexes', '626b818b061ed9e922aa9ea61f8e034e', 55), ('policies', '7dbbfcda82e89a5107ea1e1ac0947c75', 25), ('sequences', '3204fd3cf8a026f38eda5e813cb14280', 17), ('tables', '2475eebc55401eca13ed541bb5ed407d', 29)) v(component, digest, items) on v.component = fp.component and v.digest = fp.digest and v.items = fp.item_count) = 6)
  and (select count(*) from dpg_catalog."brand") = 2
  and (select count(*) from dpg_catalog."import_batch") = 159
  and (select count(*) from dpg_catalog."source_document") = 6420
  and (select count(*) from dpg_catalog."attribute_def") = 26
  and (select count(*) from dpg_catalog."attribute_applicability") = 67
  and (select count(*) from dpg_catalog."product") = 6420
  and (select count(*) from dpg_catalog."sku") = 6887
  and (select count(*) from dpg_catalog."code") = 7627
  and (select count(*) from dpg_catalog."code_conflict") = 6
  and (select count(*) from dpg_catalog."price") = 4624
  and (select count(*) from dpg_catalog."price_version") = 7192
  and (select count(*) from dpg_catalog."voucher") = 1090
  and (select count(*) from dpg_catalog."relation") = 2563
  and (select count(*) from dpg_catalog."legacy_link") = 6539
  and (select count(*) from dpg_catalog."exception") = 67
  and (select count(*) from dpg_catalog."eligibility_exception") = 0
  and (select count(*) from dpg_catalog."series") = 0
  and (select count(*) from dpg_catalog."product_series") = 0
  and (select count(*) from dpg_catalog."media") = 38640
  and (select count(*) from dpg_catalog."attribute_value") = 17401
  and (select count(*) from dpg_catalog."content") = 4031
  and (select count(*) from dpg_catalog."legacy_content_public") = 3388
  and (select count(*) from dpg_catalog."legacy_document") = 16205
  and (select count(*) from dpg_catalog."legacy_url_inventory") = 6019) end as ok
