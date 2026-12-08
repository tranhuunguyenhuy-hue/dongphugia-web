// Ceiling transition 350 MiB -> 400 MiB (Owner decision A, #670): the Production database ceiling is a pinned contract, not a setting. It lives in
//   - dpg_control.target_contract (CHECK hard_database_ceiling_bytes = 367001600 + the singleton row),
//   - three guard functions with the literal (assert_free_tier_headroom, enforce_free_tier_headroom, enforce_free_tier_headroom_statement; ~50 triggers call them),
//   - the view dpg_control.free_tier_database_guard (alert/hard thresholds).
// Everything below is generated from the LIVE Production definitions read on 2026-12-08 (read-only); the precheck pins the old function sources by md5
// so any drift stops the step. Free plan only: 400 MiB = 419,430,400 B stays under the 500 MB plan cap; no billing/storage change.
import { md5 } from './lib.mjs'

export const OLD_CEILING = 367001600
export const NEW_CEILING = 419430400 // 400 MiB
export const ALERT_1 = 367001600 // 350 MiB (the former hard stop becomes the first alert)
export const ALERT_2 = 393216000 // 375 MiB
export const CONSTRAINT = 'target_contract_hard_database_ceiling_bytes_check'

const OLD_BODIES = {
  assert: `
declare
  projected_bytes bigint;
begin
  if requested_bytes < 0 then
    raise exception 'requested_bytes must be non-negative';
  end if;

  projected_bytes := pg_database_size(current_database()) + requested_bytes;

  if projected_bytes > ${OLD_CEILING} then
    raise exception 'LEO-539 free-tier hard stop: projected database size exceeds 350 MiB';
  end if;
end;
`,
  row: `
begin
  if pg_database_size(current_database()) + pg_column_size(new)::bigint > ${OLD_CEILING} then
    raise exception 'LEO-539 free-tier hard stop: projected database size exceeds 350 MiB';
  end if;
  return new;
end;
`,
  stmt: `
begin
  if pg_database_size(current_database()) > ${OLD_CEILING} then
    raise exception 'LEO-538 free-tier hard stop: database size exceeds 350 MiB';
  end if;
  return null;
end;
`,
}
// The plan linter refuses a literal `END;` (transaction control). A plpgsql body may end with a bare END, so the bodies this plan WRITES omit that final
// semicolon; every check compares the source with its trailing whitespace and semicolon removed (Production's live text ends "end;\n").
const norm = (s) => s.replace(/\s+$/, '').replace(/;$/, '')
const bump = (s) => s.replaceAll(String(OLD_CEILING), String(NEW_CEILING)).replaceAll('350 MiB', '400 MiB')
const NEW_BODIES = Object.fromEntries(Object.entries(OLD_BODIES).map(([k, v]) => [k, norm(bump(v)) + '\n']))
const OLD_WRITTEN = Object.fromEntries(Object.entries(OLD_BODIES).map(([k, v]) => [k, norm(v) + '\n']))
export const OLD_SOURCE_MD5 = Object.fromEntries(Object.entries(OLD_BODIES).map(([k, v]) => [k, md5(norm(v))]))
export const NEW_SOURCE_MD5 = Object.fromEntries(Object.entries(NEW_BODIES).map(([k, v]) => [k, md5(norm(v))]))
// Read from Production pg_proc.prosrc (2026-12-08, full text incl. the final semicolon); the reconstruction above must reproduce them exactly.
export const PRODUCTION_OLD_MD5 = { assert: 'bd582369d184bed4771ebf9b212cf498', row: 'e70863a3acac0c015bcfddafbb93e28a', stmt: '9a32dfa2583c0783da0f9044f4a9f02e' }
export const OLD_FULL_MD5 = Object.fromEntries(Object.entries(OLD_BODIES).map(([k, v]) => [k, md5(v)]))
if (JSON.stringify(OLD_FULL_MD5) !== JSON.stringify(PRODUCTION_OLD_MD5)) throw new Error('CEILING_OLD_SOURCE_RECONSTRUCTION_DIFFERS')

const fn = (b) => [
  `CREATE OR REPLACE FUNCTION dpg_control.assert_free_tier_headroom(requested_bytes bigint DEFAULT 0)\n RETURNS void\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog'\nAS $function$${b.assert}$function$;`,
  `CREATE OR REPLACE FUNCTION dpg_control.enforce_free_tier_headroom()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'pg_catalog'\nAS $function$${b.row}$function$;`,
  `CREATE OR REPLACE FUNCTION dpg_control.enforce_free_tier_headroom_statement()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'pg_catalog'\nAS $function$${b.stmt}$function$;`,
].join('\n\n')

const viewSql = (a1, a2, hard, n1, n2, nh) => `CREATE OR REPLACE VIEW dpg_control.free_tier_database_guard WITH (security_invoker = true) AS
 SELECT pg_database_size(current_database()) AS database_bytes,
    (${a1})::bigint AS alert_${n1}_mib_bytes,
    (${a2})::bigint AS alert_${n2}_mib_bytes,
    (${hard})::bigint AS hard_stop_${nh}_mib_bytes,
        CASE
            WHEN (pg_database_size(current_database()) >= ${hard}) THEN 'HARD_STOP'::text
            WHEN (pg_database_size(current_database()) >= ${a2}) THEN 'ALERT_${n2}_MIB'::text
            WHEN (pg_database_size(current_database()) >= ${a1}) THEN 'ALERT_${n1}_MIB'::text
            ELSE 'WITHIN_BUDGET'::text
        END AS status;`

const T = 'dpg_control.target_contract'
const guarded = (to) => `-- fail closed unless the live contract is exactly the expected one (re-evaluated inside the apply transaction)
DO $g$ BEGIN
  IF (SELECT count(*) FROM ${T} WHERE singleton AND hard_database_ceiling_bytes = ${to === NEW_CEILING ? OLD_CEILING : NEW_CEILING}) <> 1 THEN
    RAISE EXCEPTION 'CEILING_CONTRACT_NOT_AS_EXPECTED';
  END IF;
END $g$;`

export function forwardSql() {
  return [
    '-- Owner decision A (#670): internal Production database ceiling 350 MiB -> 400 MiB (419430400 B). Free plan, no cost change.',
    guarded(NEW_CEILING),
    `ALTER TABLE ${T} DROP CONSTRAINT ${CONSTRAINT};`,
    `UPDATE ${T} SET hard_database_ceiling_bytes = ${NEW_CEILING} WHERE singleton AND hard_database_ceiling_bytes = ${OLD_CEILING};`,
    `ALTER TABLE ${T} ADD CONSTRAINT ${CONSTRAINT} CHECK (hard_database_ceiling_bytes = ${NEW_CEILING});`,
    fn(NEW_BODIES),
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_300_mib_bytes TO alert_375_mib_bytes;`,
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_250_mib_bytes TO alert_350_mib_bytes;`,
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN hard_stop_350_mib_bytes TO hard_stop_400_mib_bytes;`,
    viewSql(ALERT_1, ALERT_2, NEW_CEILING, 350, 375, 400),
  ].join('\n') + '\n'
}

export function rollbackSql() {
  return [
    '-- Restores the 350 MiB contract. Only valid once everything that grew the database has been rolled back (the guard re-checks the size).',
    guarded(OLD_CEILING),
    `DO $s$ BEGIN IF pg_database_size(current_database()) >= ${OLD_CEILING} THEN RAISE EXCEPTION 'CEILING_ROLLBACK_DATABASE_TOO_LARGE'; END IF; END $s$;`,
    `ALTER TABLE ${T} DROP CONSTRAINT ${CONSTRAINT};`,
    `UPDATE ${T} SET hard_database_ceiling_bytes = ${OLD_CEILING} WHERE singleton AND hard_database_ceiling_bytes = ${NEW_CEILING};`,
    `ALTER TABLE ${T} ADD CONSTRAINT ${CONSTRAINT} CHECK (hard_database_ceiling_bytes = ${OLD_CEILING});`,
    fn(OLD_WRITTEN),
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_375_mib_bytes TO alert_300_mib_bytes;`,
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN alert_350_mib_bytes TO alert_250_mib_bytes;`,
    `ALTER VIEW dpg_control.free_tier_database_guard RENAME COLUMN hard_stop_400_mib_bytes TO hard_stop_350_mib_bytes;`,
    viewSql(262144000, 314572800, OLD_CEILING, 250, 300, 350),
  ].join('\n') + '\n'
}

const srcOf = (name) => `(select md5(regexp_replace(rtrim(prosrc, E' \\n'), ';$', '')) from pg_proc where oid = to_regprocedure('dpg_control.${name}'))`
const FN = { assert: 'assert_free_tier_headroom(bigint)', row: 'enforce_free_tier_headroom()', stmt: 'enforce_free_tier_headroom_statement()' }
/** Boolean expression: the contract is in the given state (all three functions, row, constraint, view). */
export function stateExpr(which) {
  const ceiling = which === 'new' ? NEW_CEILING : OLD_CEILING
  const md5s = which === 'new' ? NEW_SOURCE_MD5 : OLD_SOURCE_MD5
  // Column names change with the thresholds, so the view is checked through its definition (a query naming either set of columns would not parse in the other state).
  const vd = `pg_get_viewdef('dpg_control.free_tier_database_guard'::regclass)`
  const view = which === 'new'
    ? `${vd} like '%(${ALERT_1})::bigint AS alert_350_mib_bytes%' and ${vd} like '%(${ALERT_2})::bigint AS alert_375_mib_bytes%' and ${vd} like '%(${NEW_CEILING})::bigint AS hard_stop_400_mib_bytes%'`
    : `${vd} like '%(262144000)::bigint AS alert_250_mib_bytes%' and ${vd} like '%(314572800)::bigint AS alert_300_mib_bytes%' and ${vd} like '%(${OLD_CEILING})::bigint AS hard_stop_350_mib_bytes%'`
  return [
    `(select count(*) = 1 from ${T} where singleton and hard_database_ceiling_bytes = ${ceiling})`,
    `exists (select 1 from pg_constraint where conrelid = '${T}'::regclass and conname = '${CONSTRAINT}' and pg_get_constraintdef(oid) like '%= ${ceiling}%')`,
    ...Object.entries(FN).map(([k, v]) => `${srcOf(v)} = '${md5s[k]}'`),
    view,
  ].join('\n  and ')
}
