with s as (
  select 'trigger' as kind, (n.nspname || '.' || c.relname) as object_name, t.tgname::text as name, t.tgenabled::text as enabled, (pn.nspname || '.' || p.proname) as function_name
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
  where not t.tgisinternal and n.nspname in ('dpg_app','dpg_commerce','dpg_control')
  union all
  select 'event_trigger', '-', e.evtname::text, e.evtenabled::text, (pn.nspname || '.' || p.proname)
  from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace pn on pn.oid = p.pronamespace)
select s.*, count(*) over () as total_rows
from s
order by s.kind, s.object_name, s.name
limit 121
