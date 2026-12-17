import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bundleScope, checkDiscovered, checkRolesFile, checkRuntimeRoles, currentSchemas, liveScopeVersion, loadContract, platformRoles, resolveBundle, roleSettingsAllow, runtimeRoles } from './backup-scope.mjs'

const c = loadContract()
describe('DPG-42 trusted backup scope', () => {
  it('pins the reviewed v2 schema inventory and the historical v1 inventory', () => {
    expect(currentSchemas(c)).toEqual(['dpg_app', 'dpg_control', 'dpg_commerce'])
    expect(c.versions['1'].schemas).toEqual(['dpg_app', 'dpg_control'])
    expect(c.versions['1'].coverage).toBe('limited')
    expect(Object.keys(c.excluded)).toEqual(['dpg_catalog', 'dpg_release']) // #597 release-plan ledger; #670 reproducible Catalogue snapshot: never a customer-data schema
    expect(currentSchemas(c)).not.toContain('dpg_catalog')
  })
  it('requires the transaction schema and its SET-only transport in scope v3', () => {
    const names = ['dpg_app', 'dpg_control', 'dpg_commerce', 'dpg_txn', 'dpg_catalog']
    expect(liveScopeVersion(c, names)).toBe(3)
    expect(liveScopeVersion(c, names.filter(name => name !== 'dpg_txn'))).toBe(2)
    expect(checkDiscovered(c, names, 3).ok).toBe(true)
    expect(checkDiscovered(c, names, 2)).toMatchObject({ ok: false, uncovered: ['dpg_txn'] })
    expect(checkDiscovered(c, names.filter(name => name !== 'dpg_txn'), 3)).toMatchObject({ ok: false, missing: ['dpg_txn'] })
    expect(resolveBundle(c, JSON.stringify(bundleScope(c, 3)))).toMatchObject({ ok: true, version: 3, coverage: 'full' })
    expect(runtimeRoles(c, 3).dpg_order_intake_login.member_of).toEqual({ dpg_txn_intake: { admin: false, inherit: false, set: true } })
  })
  it('requires Catalogue for an extended recovery point while keeping daily transaction coverage', () => {
    const daily = ['dpg_app', 'dpg_control', 'dpg_commerce', 'dpg_txn']
    const extended = [...daily, 'dpg_catalog']
    expect(liveScopeVersion(c, extended)).toBe(3)
    expect(liveScopeVersion(c, extended, 'extended')).toBe(4)
    expect(checkDiscovered(c, daily, 4)).toMatchObject({ ok: false, missing: ['dpg_catalog'] })
    expect(checkDiscovered(c, extended, 4).ok).toBe(true)
    expect(resolveBundle(c, JSON.stringify(bundleScope(c, 4)))).toMatchObject({ ok: true, version: 4, schemas: extended })
    expect(runtimeRoles(c, 4)).toEqual(runtimeRoles(c, 3))
    expect(() => liveScopeVersion(c, extended, 'typo')).toThrow('SCOPE_BACKUP_PROFILE_INVALID')
  })
  it('fails closed on an uncovered dpg_* schema (future dpg_core) or a missing approved schema', () => {
    expect(checkDiscovered(c, ['dpg_app', 'dpg_control', 'dpg_commerce'])).toMatchObject({ ok: true })
    expect(checkDiscovered(c, ['dpg_app', 'dpg_commerce', 'dpg_control', 'dpg_release'])).toMatchObject({ ok: true }) // live Production inventory 2026-12-01
    expect(checkDiscovered(c, ['dpg_app', 'dpg_catalog', 'dpg_commerce', 'dpg_control', 'dpg_release'])).toMatchObject({ ok: true }) // after plan prod-ca-catalogue (#670)
    expect(checkDiscovered(c, ['dpg_app', 'dpg_commerce', 'dpg_control', 'dpg_unreviewed'])).toMatchObject({ ok: false, reason: 'uncovered_schema' })
    expect(checkDiscovered(c, ['dpg_app', 'dpg_control', 'dpg_commerce', 'dpg_core'])).toMatchObject({ ok: false, reason: 'uncovered_schema', uncovered: ['dpg_core'] })
    expect(checkDiscovered(c, ['dpg_app', 'dpg_control'])).toMatchObject({ ok: false, reason: 'approved_schema_missing', missing: ['dpg_commerce'] })
    expect(checkDiscovered(c, ['dpg_app', 'dpg_control', 'dpg_commerce', 'Bad Name'])).toMatchObject({ ok: false, reason: 'discovered_name_invalid' })
  })
  it('accepts a bundle scope only when it equals a reviewed version exactly', () => {
    const good = JSON.stringify(bundleScope(c))
    expect(resolveBundle(c, good)).toMatchObject({ ok: true, version: 2, coverage: 'full' })
    expect(resolveBundle(c, null)).toMatchObject({ ok: true, version: 1, coverage: 'limited', historical: true })
    expect(resolveBundle(c, '{')).toMatchObject({ ok: false, reason: 'scope_json_invalid' })
    expect(resolveBundle(c, JSON.stringify({ ...bundleScope(c), version: 9 }))).toMatchObject({ ok: false, reason: 'scope_version_unknown' })
    expect(resolveBundle(c, JSON.stringify({ ...bundleScope(c), schemas: ['dpg_app'] }))).toMatchObject({ ok: false, reason: 'scope_schemas_not_reviewed' })
    expect(resolveBundle(c, JSON.stringify({ ...bundleScope(c), extra: 1 }))).toMatchObject({ ok: false, reason: 'scope_unexpected_fields' })
    expect(resolveBundle(c, JSON.stringify({ ...bundleScope(c), contract: 'x' }))).toMatchObject({ ok: false, reason: 'scope_contract_mismatch' })
  })

  describe('reviewed runtime roles (login roles that are only members of a group role)', () => {
    const good = [
      'roleattr dpg_order_intake_login super=false inherit=false createrole=false createdb=false login=true replication=false bypassrls=false connlimit=5',
      'roleexists dpg_order_intake_login',
      'member dpg_commerce_intake dpg_order_intake_login admin=false inherit=false set=true',
      'rolesetting dpg_order_intake_login statement_timeout=5s',
      'runtime_role dpg_order_intake_login present',
    ]
    it('pins the order-intake login and its NOINHERIT group membership for v2 only', () => {
      expect(Object.keys(runtimeRoles(c, 2))).toEqual(['dpg_order_intake_login'])
      expect(runtimeRoles(c, 2).dpg_order_intake_login.member_of).toEqual({ dpg_commerce_intake: { admin: false, inherit: false, set: true } })
      expect(runtimeRoles(c, 1)).toEqual({})
    })
    it('accepts a complete record and a consistent absent record', () => {
      expect(checkRuntimeRoles(c, 2, good)).toEqual({ ok: true })
      expect(checkRuntimeRoles(c, 2, ['runtime_role dpg_order_intake_login absent', 'roleexists dpg_commerce_intake'])).toEqual({ ok: true })
    })
    it('fails closed when the record is missing, inconsistent, unreviewed or weaker than the reviewed policy', () => {
      const without = (re) => good.filter((l) => !re.test(l))
      expect(checkRuntimeRoles(c, 2, without(/^runtime_role/))).toMatchObject({ ok: false, reason: 'runtime_roles_missing' })
      expect(checkRuntimeRoles(c, 2, [...good, 'runtime_role dpg_other present'])).toMatchObject({ ok: false, reason: 'runtime_role_unreviewed' })
      expect(checkRuntimeRoles(c, 2, [...good.slice(0, 4), 'runtime_role dpg_order_intake_login absent'])).toMatchObject({ ok: false, reason: 'runtime_role_inconsistent' })
      expect(checkRuntimeRoles(c, 2, without(/^roleattr|^roleexists/))).toMatchObject({ ok: false, reason: 'runtime_role_inconsistent' })
      expect(checkRuntimeRoles(c, 2, without(/^member/))).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
      expect(checkRuntimeRoles(c, 2, good.map((l) => l.replace('inherit=false set=true', 'inherit=true set=true')))).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
      expect(checkRuntimeRoles(c, 2, good.map((l) => l.replace('createrole=false', 'createrole=true')))).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
      expect(checkRuntimeRoles(c, 2, good.map((l) => l.replace('login=true', 'login=false')))).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
      expect(checkRuntimeRoles(c, 2, good.map((l) => l.replace('inherit=false createrole', 'inherit=true createrole')))).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
      expect(checkRuntimeRoles(c, 2, [...good, 'member dpg_commerce_owner dpg_order_intake_login admin=false inherit=false set=true'])).toMatchObject({ ok: false, reason: 'runtime_role_policy_differs' })
    })
  })

  describe('provider-controlled role edges and the role-setting allowlist (TL 10174)', () => {
    // the exact Production shapes reported by the read-only precheck: six groups, each with two grantor rows for member postgres
    const two = (g, second) => [
      `platform_edge ${g} postgres grantor=supabase_admin admin=true inherit=false set=false`,
      `platform_edge ${g} postgres grantor=postgres ${second}`,
    ]
    const production = [
      ...['dpg_admin_api', 'dpg_migration', 'dpg_readonly', 'dpg_runtime'].flatMap((g) => two(g, 'admin=false inherit=true set=true')),
      ...['dpg_direct_read', 'dpg_direct_import'].flatMap((g) => two(g, 'admin=false inherit=false set=false')),
    ]
    it('treats only postgres as provider-controlled in v2 and nothing in v1', () => {
      expect(platformRoles(c, 2)).toEqual(['postgres'])
      expect(platformRoles(c, 1)).toEqual([])
      expect(roleSettingsAllow(c, 1)).toEqual({})
    })
    it('#597: accepts the live Production roles.txt edges observed read-only on 2026-12-01 (incl. the Supabase API role authenticated)', () => {
      const live = [
        'platform_edge authenticated postgres grantor=supabase_admin admin=true inherit=true set=true',
        ...production,
        ...['dpg_backup_reader', 'dpg_commerce_intake', 'dpg_commerce_owner', 'dpg_m2_snapshot_read', 'dpg_migration_login', 'dpg_order_intake_login',
          'dpg_public_catalogue', 'dpg_readonly_login', 'dpg_runtime_login'].map((g) => `platform_edge ${g} postgres grantor=supabase_admin admin=true inherit=false set=false`),
        'member dpg_commerce_intake dpg_order_intake_login admin=false inherit=false set=true',
      ]
      expect(live.filter((l) => l.startsWith('platform_edge '))).toHaveLength(22)
      expect(checkRolesFile(c, 2, live)).toEqual({ ok: true })
    })
    it('accepts the six two-grantor pairs exactly as Production has them', () => {
      expect(production).toHaveLength(12)
      expect(checkRolesFile(c, 2, production)).toEqual({ ok: true })
    })
    it('rejects an elevated, foreign or malformed provider edge instead of letting a replay collapse it', () => {
      const bad = (line) => checkRolesFile(c, 2, [...production, line])
      expect(bad('platform_edge dpg_runtime postgres grantor=postgres admin=true inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge dpg_runtime postgres grantor=supabase_admin admin=true inherit=true set=false')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge dpg_runtime postgres grantor=dpg_operator admin=false inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge dpg_runtime dpg_operator grantor=postgres admin=false inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge dpg_runtime postgres admin=false inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_malformed' })
      // #597: the Supabase API-role edge shape is accepted only for its four platform groups, never for a dpg_* group
      expect(bad('platform_edge dpg_runtime postgres grantor=supabase_admin admin=true inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge dpg_commerce_owner postgres grantor=supabase_admin admin=true inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
      expect(bad('platform_edge authenticated postgres grantor=postgres admin=true inherit=true set=true')).toMatchObject({ ok: false, reason: 'platform_edge_unreviewed' })
    })
    it('fails closed on an ambiguous (group, member) pair outside the provider principals', () => {
      expect(checkRolesFile(c, 2, [...production, 'member_conflict dpg_commerce_intake dpg_order_intake_login'])).toMatchObject({ ok: false, reason: 'role_edge_multi_grantor_unsupported' })
    })
    it('exports only reviewed role settings and never echoes a value', () => {
      const ok = ['statement_timeout=5s', 'statement_timeout=15min', 'lock_timeout=3s', 'idle_in_transaction_session_timeout=10s', 'default_transaction_read_only=on',
        'application_name=dpg-runtime', 'application_name=dpg-readonly', 'row_security=off', 'row_security=on', 'search_path=dpg_app', 'search_path=dpg_app, public', 'search_path="$user", public',
        'search_path=pg_catalog, dpg_app, dpg_control, dpg_commerce, public, auth, extensions, pg_temp']
      for (const kv of ok) expect(checkRolesFile(c, 2, [`rolesetting dpg_runtime ${kv}`]), kv).toEqual({ ok: true })
      const secret = 'sk-live-synthetic-secret'
      const cases = [
        [`rolesetting dpg_runtime app.api_key=${secret}`, 'role_setting_unreviewed'],
        [`rolesetting dpg_runtime application_name=${secret}`, 'role_setting_value_rejected'],
        [`rolesetting dpg_runtime statement_timeout=${secret}`, 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime search_path=dpg_app; drop table x', 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime search_path=Dpg_App', 'role_setting_value_rejected'],
        [`rolesetting dpg_runtime search_path=dpg_app, ${secret}`, 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime search_path=dpg_app_extra', 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime search_path=$user, public', 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime row_security=maybe', 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime row_security=1', 'role_setting_value_rejected'],
        [`rolesetting dpg_runtime row_security=${secret}`, 'role_setting_value_rejected'],
        ['rolesetting dpg_runtime Row_Security=off', 'role_setting_unreviewed'],
        [`rolesetting_rejected dpg_runtime app.api_key name_unreviewed`, 'role_setting_unreviewed'],
        [`rolesetting_rejected dpg_runtime application_name value_rejected`, 'role_setting_value_rejected'],
      ]
      for (const [line, reason] of cases) {
        const r = checkRolesFile(c, 2, [line])
        expect(r, line).toMatchObject({ ok: false, reason })
        expect(JSON.stringify(r)).not.toContain(secret)
      }
    })
    it('keeps the allowlist reviewed: the setting names of the Production precheck crosswalk and nothing else', () => {
      expect(Object.keys(roleSettingsAllow(c, 2)).sort()).toEqual(['application_name', 'default_transaction_read_only', 'idle_in_transaction_session_timeout', 'lock_timeout', 'row_security', 'search_path', 'statement_timeout'])
    })
    it('accepts one line per reviewed setting name (Production crosswalk) and rejects a v1-style export of anything else', () => {
      const crosswalk = ['statement_timeout=15s', 'lock_timeout=3s', 'idle_in_transaction_session_timeout=15s', 'default_transaction_read_only=on', 'row_security=off', 'application_name=dpg-migration', 'search_path=dpg_app']
      expect(checkRolesFile(c, 2, crosswalk.map((kv) => `rolesetting dpg_m2_snapshot_read ${kv}`))).toEqual({ ok: true })
      expect(checkRolesFile(c, 1, ['rolesetting dpg_runtime statement_timeout=5s'])).toMatchObject({ ok: false, reason: 'role_setting_unreviewed' })
    })
  })
})

describe('#597 collation-independent definition hashes', () => {
  // Production uses the ICU en-US collation, the scratch restore a libc en_US one: on the real dpg_app policy texts the two orders
  // differ in 45 of 189 rows, so a locale-dependent ORDER BY inside a hashed aggregate made identical definitions hash differently.
  const sql = readFileSync('scripts/backup/m5-manifest.sql', 'utf8')
  it('orders every hashed aggregate of the v2 manifest with COLLATE "C"', () => {
    expect(sql).toContain(`md5(string_agg(d, E'\\n' order by d collate "C"))`)
    expect(sql).toContain('unnest(d.defaclacl) x order by x::text collate "C")')
    expect(sql).not.toMatch(/order by [0-9]+ collate/i) // an ordinal with COLLATE is a constant expression, not a column reference
    expect(sql).not.toMatch(/string_agg\([^)]*order by [a-z_.]+\)\)/i)
  })
  it('rewrites only the pinned ANY((ARRAY[varchar literals])::text[]) policy shape; no global stripping', () => {
    expect(sql.match(/\$r1\$/g)).toHaveLength(8) // qual + with_check, in defs and defitem
    expect(sql.match(/\$r2\$/g)).toHaveLength(8)
    expect(sql).not.toContain("'[()]', '', 'g'")
    expect(sql).not.toContain("'::(character varying|text")
    expect(sql).toContain('pg_get_constraintdef(c.oid) as d')
  })
})

// Executable proof against the CI PostgreSQL service (skipped locally unless POSTGRES_SNAPSHOT_INTEGRATION_URL is set).
const pgUrl = process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
;(pgUrl ? describe : describe.skip)('#597 pinned policy canonicalization (executed)', () => {
  it('maps the stored form to the restored form exactly and keeps literal/grouping/operator changes distinct', async () => {
    const { default: pg } = await import('pg')
    const sql = readFileSync('scripts/backup/m5-manifest.sql', 'utf8')
    const expr = sql.match(/regexp_replace\(regexp_replace\(coalesce\(qual, ''\),[\s\S]*?'\(ARRAY\[\\1\]\)', 'g'\)/)[0].replace("coalesce(qual, '')", "coalesce($1, '')")
    const c = new pg.Client({ connectionString: pgUrl }); await c.connect()
    try {
      const canon = async (x) => (await c.query(`select ${expr} as v`, [x])).rows[0].v
      const stored = "((is_active = true) AND ((slug)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))"
      const restored = "((is_active = true) AND ((slug)::text = ANY (ARRAY[('a'::character varying)::text, ('b'::character varying)::text])))"
      expect(await canon(stored)).toBe(restored)
      expect(await canon(restored)).toBe(restored)
      expect(await canon(stored.replace("'b'", "'c'"))).not.toBe(restored)
      expect(await canon(stored.replace('AND', 'OR'))).not.toBe(restored)
      expect(await canon('((x = 1) OR ((y = 2) AND (z = 3)))')).not.toBe(await canon('(((x = 1) OR (y = 2)) AND (z = 3))'))
      expect(await canon("(x = ANY ((ARRAY['a'::character varying, y])::text[]))")).toBe("(x = ANY ((ARRAY['a'::character varying, y])::text[]))")
    } finally { await c.end() }
  })
})
