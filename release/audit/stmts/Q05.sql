select n.nspname as schema_name, c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced, count(pol.oid) as policies,
       coalesce(string_agg(distinct case when pol.oid is null then null else case pol.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end end, ','), '') as commands,
       coalesce(string_agg(distinct coalesce((select string_agg(distinct case when x = 0 then 'PUBLIC' else pg_get_userbyid(x) end, ',') from unnest(pol.polroles) x), ''), ';'), '') as policy_roles,
       count(*) over () as total_rows
from pg_class c join pg_namespace n on n.oid = c.relnamespace
left join pg_policy pol on pol.polrelid = c.oid
where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and c.relkind in ('r','p')
group by n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity
order by n.nspname, c.relname
limit 151
