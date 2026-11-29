with repo(schema_name, func_name, repo_md5) as (values
    ('dpg_commerce', 'append_only', 'f7f225ae1d36a22749df7a7aa48d125f'),
    ('dpg_commerce', 'cart_check', '14f2546fc79a437bd2f649d54d4d525e'),
    ('dpg_commerce', 'clean_contact', '5843fdb2bc8d6d27f06e45d8f17cff2e'),
    ('dpg_commerce', 'clean_items', 'e7a02410b2a76c852b3e80a6d7002b2a'),
    ('dpg_commerce', 'new_code', 'bed7e45f6594715e31575d6a6cd5af35'),
    ('dpg_commerce', 'order_submit', '53c31a285ae4c0c0d14a0a68aee9d37e'),
    ('dpg_commerce', 'product_snapshot', 'de5d7a91dfb7ab8e4287d98b669207f8'),
    ('dpg_commerce', 'quote_submit', '497b38832c21b28b029982ab101e24db'),
    ('dpg_commerce', 'rate_hit', 'b9e46553fed9e3ef0c0581eb676ded0b'),
    ('dpg_commerce', 'status_guard', 'a6fdb75b225dcc3b16f2609b46ac4308')),
fn as (
  select p.oid, n.nspname as schema_name, p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prokind,
         p.prosecdef, pg_get_userbyid(p.proowner) as owner_role, (p.proconfig is not null) as has_function_config, md5(p.prosrc) as body_md5,
         p.proacl, p.proowner
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('dpg_app','dpg_commerce','dpg_control')
     or (n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')))
select f.schema_name, f.proname, f.args, f.prokind, f.prosecdef, f.owner_role, f.has_function_config,
       exists (select 1 from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_execute,
       (select string_agg(r.rolname, ',' order by r.rolname) from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)' and has_function_privilege(r.oid, f.oid, 'EXECUTE')) as roles_execute,
       f.body_md5, rp.repo_md5, (f.body_md5 = rp.repo_md5) as matches_repo,
       count(*) over () as total_rows
from fn f left join repo rp on rp.schema_name = f.schema_name and rp.func_name = f.proname
order by f.schema_name, f.proname, f.args
limit 301
