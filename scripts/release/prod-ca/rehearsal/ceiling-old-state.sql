-- GENERATED from ceiling.mjs rollbackSql(): the Production 350 MiB state of the guard functions and view
CREATE OR REPLACE FUNCTION dpg_control.assert_free_tier_headroom(requested_bytes bigint DEFAULT 0)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  projected_bytes bigint;
begin
  if requested_bytes < 0 then
    raise exception 'requested_bytes must be non-negative';
  end if;

  projected_bytes := pg_database_size(current_database()) + requested_bytes;

  if projected_bytes > 367001600 then
    raise exception 'LEO-539 free-tier hard stop: projected database size exceeds 350 MiB';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION dpg_control.enforce_free_tier_headroom()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
begin
  if pg_database_size(current_database()) + pg_column_size(new)::bigint > 367001600 then
    raise exception 'LEO-539 free-tier hard stop: projected database size exceeds 350 MiB';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION dpg_control.enforce_free_tier_headroom_statement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
begin
  if pg_database_size(current_database()) > 367001600 then
    raise exception 'LEO-538 free-tier hard stop: database size exceeds 350 MiB';
  end if;
  return null;
end;
$function$;
CREATE VIEW dpg_control.free_tier_database_guard WITH (security_invoker = true) AS
 SELECT pg_database_size(current_database()) AS database_bytes,
    (262144000)::bigint AS alert_250_mib_bytes,
    (314572800)::bigint AS alert_300_mib_bytes,
    (367001600)::bigint AS hard_stop_350_mib_bytes,
        CASE
            WHEN (pg_database_size(current_database()) >= 367001600) THEN 'HARD_STOP'::text
            WHEN (pg_database_size(current_database()) >= 314572800) THEN 'ALERT_300_MIB'::text
            WHEN (pg_database_size(current_database()) >= 262144000) THEN 'ALERT_250_MIB'::text
            ELSE 'WITHIN_BUDGET'::text
        END AS status;

-- a statement trigger like the ~50 Production ones, on the stand-in app table (created after it exists, see below)
