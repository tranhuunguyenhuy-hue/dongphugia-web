-- S4 DRAFT (needs its own approval): explicit drops of the objects registered by this step, no CASCADE; any unregistered object or dependency makes a statement fail.
do $rb$
declare r record; n integer;
begin
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'dpg_pilot' and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
    and c.relname not in ('pilot_object', 'pilot_baseline') and not exists (select 1 from dpg_pilot.pilot_object o where o.identity = 'dpg_pilot.' || c.relname and o.note = 'S3 test-pilot-slice');
  if n > 0 then raise exception 'PILOT_S3_CLEANUP_UNREGISTERED_RELATIONS:%', n; end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'dpg_pilot'
    and not exists (select 1 from dpg_pilot.pilot_object o where o.kind = 'function' and o.identity = 'dpg_pilot.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' and o.note = 'S3 test-pilot-slice');
  if n > 0 then raise exception 'PILOT_S3_CLEANUP_UNREGISTERED_FUNCTIONS:%', n; end if;
  for r in select identity from dpg_pilot.pilot_object where kind = 'view' and note = 'S3 test-pilot-slice' order by case identity when 'dpg_pilot.p_eligible_sku' then 1 when 'dpg_pilot.p_visible_sku' then 2 else 3 end loop execute 'drop view ' || r.identity; end loop;
  for r in select identity from dpg_pilot.pilot_object where kind = 'table' and note = 'S3 test-pilot-slice' order by case identity when 'dpg_pilot.p_quote' then 1 when 'dpg_pilot.p_rfq' then 2 when 'dpg_pilot.p_order' then 3 when 'dpg_pilot.p_grant' then 4 when 'dpg_pilot.p_history' then 5 when 'dpg_pilot.p_map' then 6 when 'dpg_pilot.p_src_record' then 7 when 'dpg_pilot.p_attr' then 8 when 'dpg_pilot.p_sku' then 9 when 'dpg_pilot.p_product' then 10 when 'dpg_pilot.p_principal' then 11 when 'dpg_pilot.p_brand' then 12 else 13 end loop
    execute 'drop table ' || r.identity;
  end loop;
  for r in select identity from dpg_pilot.pilot_object where kind = 'function' and note = 'S3 test-pilot-slice' loop execute 'drop function ' || r.identity; end loop;
  delete from dpg_pilot.pilot_object where note = 'S3 test-pilot-slice';
end
$rb$
