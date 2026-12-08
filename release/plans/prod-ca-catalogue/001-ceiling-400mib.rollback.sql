DO $tm$ BEGIN
  IF (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' THEN RETURN; END IF;
  EXECUTE $b$-- Restores the 350 MiB contract. Only valid once everything that grew the database has been rolled back (the guard re-checks the size).
-- fail closed unless the live contract is exactly the expected one (re-evaluated inside the apply transaction)
DO $g$ BEGIN
  IF (SELECT count(*) FROM dpg_control.target_contract WHERE singleton AND hard_database_ceiling_bytes = 419430400) <> 1 THEN
    RAISE EXCEPTION 'CEILING_CONTRACT_NOT_AS_EXPECTED';
  END IF;
END $g$;
DO $s$ BEGIN IF pg_database_size(current_database()) >= 367001600 THEN RAISE EXCEPTION 'CEILING_ROLLBACK_DATABASE_TOO_LARGE'; END IF; END $s$;
ALTER TABLE dpg_control.target_contract DROP CONSTRAINT target_contract_hard_database_ceiling_bytes_check;
UPDATE dpg_control.target_contract SET hard_database_ceiling_bytes = 367001600 WHERE singleton AND hard_database_ceiling_bytes = 419430400;
ALTER TABLE dpg_control.target_contract ADD CONSTRAINT target_contract_hard_database_ceiling_bytes_check CHECK (hard_database_ceiling_bytes = 367001600);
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
end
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
end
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
end
$function$;
ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_375_mib_bytes TO alert_300_mib_bytes;
ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_350_mib_bytes TO alert_250_mib_bytes;
ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN hard_stop_400_mib_bytes TO hard_stop_350_mib_bytes;
CREATE OR REPLACE VIEW dpg_control.free_tier_database_guard WITH (security_invoker = true) AS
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
$b$;
END $tm$;
