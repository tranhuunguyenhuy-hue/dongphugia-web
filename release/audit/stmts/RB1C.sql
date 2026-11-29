with allow(key, pattern) as (values
  ('application_name', '^(dpg-migration|dpg-runtime|dpg-readonly)$'),
  ('default_transaction_read_only', '^(on|off|true|false)$'),
  ('idle_in_transaction_session_timeout', '^[0-9]{1,9}(ms|s|min|h|d)?$'),
  ('lock_timeout', '^[0-9]{1,9}(ms|s|min|h|d)?$'),
  ('row_security', '^(on|off|true|false)$'),
  ('search_path', '^("[$]user"|pg_catalog|dpg_app|dpg_control|dpg_commerce|public|auth|extensions|pg_temp)(, ?("[$]user"|pg_catalog|dpg_app|dpg_control|dpg_commerce|public|auth|extensions|pg_temp)){0,8}$'),
  ('statement_timeout', '^[0-9]{1,9}(ms|s|min|h|d)?$')),
st as (
  select case when d.setrole = 0 then 'ALL' else pg_get_userbyid(d.setrole) end as role_name, split_part(c, '=', 1) as key, substr(c, length(split_part(c, '=', 1)) + 2) as val, (d.setdatabase <> 0) as per_database
  from pg_db_role_setting d cross join lateral unnest(d.setconfig) c
  where d.setrole = 0 or pg_get_userbyid(d.setrole) ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)'),
agg as (
  select st.role_name, st.key, st.per_database, (a.key is not null) as key_reviewed, coalesce(st.val ~ a.pattern, false) as value_matches_allowlist, count(*) as n
  from st left join allow a on a.key = st.key
  group by st.role_name, st.key, st.per_database, (a.key is not null), coalesce(st.val ~ a.pattern, false))
select agg.role_name, case when agg.key_reviewed then agg.key else 'UNREVIEWED_KEY' end as setting_key, agg.per_database, agg.key_reviewed, agg.value_matches_allowlist, agg.n, count(*) over () as total_rows
from agg
order by 1, 2, 3
limit 41
