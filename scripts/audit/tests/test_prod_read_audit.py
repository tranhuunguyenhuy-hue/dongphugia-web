#!/usr/bin/env python3
"""Focused synthetic tests for the E3 prototype (LOCAL ONLY: PG17 fixture on 127.0.0.1:54331, disposable keys, inert values)."""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, yaml
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prod_read_audit as A
from runner_lib3 import build

H = os.path.dirname(os.path.abspath(__file__)); os.chdir(H)
ADMIN = ['psql', '-h', '127.0.0.1', '-p', '54331', '-U', 'supabase_admin', '-d', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1']
SYN_PW = 'synthetic-fixture-password-inert-0001'          # inert fixture value, local cluster only
FULL = json.load(open('E3_full.manifest.json')); CORE = json.load(open('E3_core.manifest.json'))
results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))


def sql(s):
    r = subprocess.run(ADMIN + ['-c', s], capture_output=True, text=True); assert r.returncode == 0, r.stderr; return r.stdout


def stop_reason(fn, *a, **k):
    try: fn(*a, **k); return None
    except A.Stop as e: return e.reason


# ------------------------------------------------------------------ A. approval gate (pure function over GitHub API JSON)
SHA = 'a' * 40; RUN = '900001'
def approval(**over):
    a = {'approval_issue': 600, 'scope': 'full', 'runner_sha256': FULL['runner_sha256'],
         'manifest_sha256': hashlib.sha256(open('E3_full.manifest.json', 'rb').read()).hexdigest(), 'target_ref': A.PROJECT_REF, 'recipient': ''}
    a.update(over); p = tempfile.mktemp(suffix='.json', dir=T); json.dump(a, open(p, 'w')); return p, a
def env(**over):
    e = {'GITHUB_EVENT_NAME': 'workflow_dispatch', 'GITHUB_REPOSITORY': A.REPO, 'GITHUB_REF': 'refs/heads/main', 'GITHUB_ACTOR': A.OWNER,
         'GITHUB_TRIGGERING_ACTOR': A.OWNER, 'GITHUB_RUN_ATTEMPT': '1', 'GITHUB_SHA': SHA, 'GITHUB_RUN_ID': RUN,
         'GITHUB_WORKFLOW_REF': f'{A.REPO}/{A.WORKFLOW_PATH}@refs/heads/main'}
    e.update(over); return e
def comments(*bodies, login=A.OWNER, edited=False):
    return [{'id': i + 1, 'user': {'login': login}, 'body': b, 'created_at': '2026-12-01T00:00:00Z',
             'updated_at': '2026-12-01T00:05:00Z' if edited else '2026-12-01T00:00:00Z'} for i, b in enumerate(bodies)]
def jf(obj): p = tempfile.mktemp(suffix='.json', dir=T); json.dump(obj, open(p, 'w')); return p
def gate(ap, cm, runs=(), main=SHA, **e):
    return stop_reason(A.approve, ap, jf(list(cm)), jf(list(runs)), main, env=env(**e))

T = tempfile.mkdtemp(prefix='e3t-')
ap, a = approval(); GO = f'AUDIT-GO {SHA} {a["manifest_sha256"]} {A.PROJECT_REF} full'
check('A01 valid Owner AUDIT-GO accepted', gate(ap, comments('ok\n' + GO)) is None)
check('A02 schedule/push/PR event refused', gate(ap, comments(GO), GITHUB_EVENT_NAME='push') == 'event_not_manual')
check('A03 non-main ref refused', gate(ap, comments(GO), GITHUB_REF='refs/heads/x') == 'ref_not_main')
check('A04 rerun (attempt 2) refused', gate(ap, comments(GO), GITHUB_RUN_ATTEMPT='2') == 'rerun_refused')
check('A05 other actor refused', gate(ap, comments(GO), GITHUB_TRIGGERING_ACTOR='someone') == 'actor')
check('A06 stale SHA (main moved) refused', gate(ap, comments(GO), main='b' * 40) == 'sha_not_main_head')
check('A07 missing GO refused', gate(ap, comments('looks fine')) == 'go_missing_or_ambiguous')
check('A08 GO for another SHA refused', gate(ap, comments(GO.replace(SHA, 'c' * 40))) == 'go_missing_or_ambiguous')
check('A09 GO with tampered digest refused', gate(ap, comments(GO.replace(a['manifest_sha256'][:6], '000000'))) == 'go_missing_or_ambiguous')
check('A10 GO for other scope (core) refused', gate(ap, comments(GO.replace(' full', ' core'))) == 'go_missing_or_ambiguous')
check('A11 GO for TEST ref refused', gate(ap, comments(GO.replace(A.PROJECT_REF, 'uybumsnyqpwcidjxmfsv'))) == 'go_missing_or_ambiguous')
check('A12 GO quoted/indented/in code refused', gate(ap, comments('> ' + GO, '  ' + GO, '`' + GO + '`')) == 'go_missing_or_ambiguous')
check('A13 GO from non-Owner refused', gate(ap, comments(GO, login='intruder')) == 'go_missing_or_ambiguous')
check('A14 edited GO comment refused', gate(ap, comments(GO, edited=True)) == 'go_missing_or_ambiguous')
check('A15 two GO comments = ambiguous', gate(ap, comments(GO, GO)) == 'go_missing_or_ambiguous')
check('A16 revoke wins over GO', gate(ap, comments(GO, f'AUDIT-NO-GO {SHA}')) == 'go_revoked')
check('A17 revoke counted even if edited', gate(ap, comments(GO) + [dict(comments(f'AUDIT-GO-REVOKE {SHA}', edited=True)[0], id=9)]) == 'go_revoked')
def job(steps=None, conclusion='failure', status='completed', runner='GitHub Actions 1'):
    return {'name': A.AUDIT_JOB, 'status': status, 'conclusion': conclusion, 'runner_name': runner, 'steps': steps if steps is not None else []}
def step(name, status='completed', started='2026-12-01T00:01:00Z'): return {'name': name, 'status': status, 'started_at': started}
gate_ok = {'name': 'Approval gate (no secrets)', 'status': 'completed', 'conclusion': 'success', 'steps': [step('Exact main SHA, Owner AUDIT-GO, no rerun/duplicate')]}
prior = {'id': 900000, 'head_sha': SHA, 'path': A.WORKFLOW_PATH, 'status': 'completed', 'conclusion': 'failure'}
connected = dict(prior, jobs=[gate_ok, job([step('Re-check approval after the environment review (GO may have been revoked while waiting)'), step(A.CRED_STEP)])])
check('A18 replay after a failed run that reached the credential step refused', gate(ap, comments(GO), [connected]) == 'replay_after_connection')
check('A19 concurrent queued/waiting run refused', gate(ap, comments(GO), [dict(prior, status='waiting', conclusion=None, jobs=[gate_ok, job(status='waiting', conclusion=None, runner=None)])]) == 'concurrent_run')
check('A20 cancelled while waiting for review (audit job never ran) does not block', gate(ap, comments(GO), [dict(prior, conclusion='cancelled', jobs=[gate_ok, job(conclusion='cancelled', runner=None)])]) is None)
check('A20b cancelled AFTER the credential step started is still consumed', gate(ap, comments(GO), [dict(connected, conclusion='cancelled', jobs=[gate_ok, job([step(A.CRED_STEP, status='completed')], conclusion='cancelled')])]) == 'replay_after_connection')
check('A20c environment rejected (no runner, no steps) does not block', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job(conclusion='failure', runner=None)])]) is None)
check('A20d gate-only failure (audit job skipped) does not block', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job(conclusion='skipped', runner=None)])]) is None)
check('A20e audit job stopped before the credential step (pins failed) does not block', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job([step('Pinned bytes (CA, manifest, runner) and byte-exact regeneration'), step(A.CRED_STEP, status='pending', started=None)])])]) is None)
check('A20i a skipped connect step that still carries started_at (GitHub shape) is not a connection', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job([dict(step(A.CRED_STEP), conclusion='skipped')])])]) is None)
check('A20h credential shape refused before connecting (connect step skipped) does not consume the SHA', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job([step('Validate the credential shape (no connection)'), dict(step(A.CRED_STEP, status='completed'), conclusion='skipped')], conclusion='failure')])]) is None)
check('A20f prior run with unknown jobs data fails closed', gate(ap, comments(GO), [dict(prior)]) == 'replay_after_connection' and gate(ap, comments(GO), [dict(prior, jobs=[])]) == 'replay_after_connection')
check('A20g ran on a runner but no step data fails closed', gate(ap, comments(GO), [dict(prior, jobs=[gate_ok, job([], conclusion='cancelled')])]) == 'replay_after_connection')
check('A21 approval file with TEST target refused', stop_reason(A.load_approval, approval(target_ref='uybumsnyqpwcidjxmfsv')[0]) == 'target_ref_not_production')
check('A22 approval file extra key refused', stop_reason(A.load_approval, approval(sql='select 1')[0]) == 'approval_file_shape')

# ------------------------------------------------------------------ B. byte pins + regeneration
CA = os.path.join(os.environ['REPO_ROOT'], 'scripts/backup/certificates/supabase-prod-ca-2021.crt')
check('B01 exact pins accepted', stop_reason(A.pins, ap, 'E3_full.psql', 'E3_full.manifest.json', CA, lint='lint3.py') is None)
def tamper_copy(src, fn):
    p = tempfile.mktemp(dir=T); open(p, 'w').write(fn(open(src).read())); return p
r1 = tamper_copy('E3_full.psql', lambda t: t.replace("SET LOCAL lock_timeout = '2s';", "SET LOCAL lock_timeout = '3s';"))
check('B02 one-byte runner tamper refused', stop_reason(A.pins, ap, r1, 'E3_full.manifest.json', CA) == 'runner_digest_mismatch')
m1 = tamper_copy('E3_full.manifest.json', lambda t: t.replace('"cap": 7000', '"cap": 7001'))
check('B03 manifest tamper refused', stop_reason(A.pins, ap, 'E3_full.psql', m1, CA) == 'manifest_digest_mismatch')
c1 = tamper_copy(CA, lambda t: t + '\n')
check('B04 CA file change refused', stop_reason(A.pins, ap, 'E3_full.psql', 'E3_full.manifest.json', c1) == 'ca_changed')
apc, _ = approval(scope='core')
check('B05 scope/manifest mismatch refused', stop_reason(A.pins, apc, 'E3_full.psql', 'E3_full.manifest.json', CA) in ('scope_size', 'runner_digest_mismatch'))
# self-consistent forgery: altered runner text with re-pinned manifest and approval -> only the byte-exact regeneration catches it
r2 = tamper_copy('E3_full.psql', lambda t: t.replace('\\echo G0_TARGET_FAIL :tc_reason\nROLLBACK;\n\\quit', '\\echo G0_TARGET_FAIL :tc_reason'))
m2 = json.load(open('E3_full.manifest.json')); m2['runner_sha256'] = A.sha256_file(r2); m2p = jf(m2)
ap2, _ = approval(runner_sha256=m2['runner_sha256'], manifest_sha256=A.sha256_file(m2p))
check('B06 re-pinned forged runner refused by regeneration', stop_reason(A.pins, ap2, r2, m2p, CA, lint='lint3.py') == 'runner_not_byte_exact_regeneration')

# ------------------------------------------------------------------ C. target binding outside the runner (no secret printed)
def url(user=f'{A.AUDIT_ROLE}.{A.PROJECT_REF}', host=A.POOLER_HOST, port='5432', path='/postgres', q=''):
    return f'postgresql://{user}:{SYN_PW}@{host}:{port}{path}{q}'
priv = os.path.join(T, 'priv')
check('C01 exact session-pooler URL accepted', stop_reason(A.target, url(), priv, CA) is None)
st = os.stat(os.path.join(priv, '.pgpass')).st_mode & 0o777; dst = os.stat(priv).st_mode & 0o777
envtxt = open(os.path.join(priv, 'libpq.env')).read()
check('C02 private files 0700/0600, password only in .pgpass', st == 0o600 and dst == 0o700 and SYN_PW not in envtxt and 'PGSSLMODE=verify-full' in envtxt)
for name, u, why in [('C03 TEST project ref', url(user=f'{A.AUDIT_ROLE}.uybumsnyqpwcidjxmfsv'), 'role_or_project_ref'),
                     ('C04 transaction pooler 6543', url(port='6543'), 'port_not_session_mode'),
                     ('C05 implicit port', url().replace(':5432', ''), 'port_not_session_mode'),
                     ('C06 other host (direct/other region)', url(host=f'db.{A.PROJECT_REF}.supabase.co'), 'host_not_session_pooler'),
                     ('C07 sslmode=disable option', url(q='?sslmode=disable'), 'url_options_refused'),
                     ('C08 backup reader credential', url(user=f'dpg_backup_reader.{A.PROJECT_REF}'), 'role_or_project_ref'),
                     ('C09 owner credential', url(user=f'postgres.{A.PROJECT_REF}'), 'role_or_project_ref'),
                     ('C10 other database', url(path='/other'), 'database'),
                     ('C11 short/missing password', url().replace(SYN_PW, 'x'), 'password_too_short'), ('C11b password with a colon', url().replace(SYN_PW, 'abcdefghij:klmnopqrstuv'), 'password_chars')]:
    check(name + ' refused', stop_reason(A.target, u, os.path.join(T, 'p2'), CA) == why)
check('C11c 20-char generated password (xxxxxx-xxxxxx-xxxxxx) accepted', stop_reason(A.target, url().replace(SYN_PW, 'aB3dE5-gH7jK9-mN1pQ3'), os.path.join(T, 'p4'), CA) is None)
out = subprocess.run([sys.executable, 'prod_read_audit.py', 'target', CA], env=dict(os.environ, AUDIT_DATABASE_URL=url(port='6543'), AUDIT_PRIVATE_DIR=os.path.join(T, 'p3')), capture_output=True, text=True)
check('C12 CLI failure prints category only (no URL/password/host)', out.returncode == 1 and SYN_PW not in out.stdout + out.stderr and A.POOLER_HOST not in out.stdout + out.stderr and out.stdout.startswith('E3 status=FAIL stage=target reason=port_not_session_mode'))

# ------------------------------------------------------------------ D. dynamic SQL on the PG17 fixture via the real wrapper path
PSQL_ENV_BASE = dict(os.environ)
def local_libpq(sslmode='disable', root=None, host='127.0.0.1', user='dpg_audit_reader'):
    e = {k: v for k, v in PSQL_ENV_BASE.items() if not k.startswith('PG')}
    e.update(PGHOST=host, PGPORT='54331', PGDATABASE='postgres', PGUSER=user, PGPASSWORD=SYN_PW, PGSSLMODE=sslmode, PGCONNECT_TIMEOUT='5')
    if root: e['PGSSLROOTCERT'] = root
    return e
def run_runner(runner='E3_full.psql', manifest='E3_full.manifest.json', **kw):
    d = tempfile.mkdtemp(dir=T); r = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', runner], env=local_libpq(**kw), capture_output=True, text=True)
    open(f'{d}/raw.out', 'w').write(r.stdout); open(f'{d}/raw.err', 'w').write(r.stderr)
    return d, r, stop_reason(A.validate, manifest, f'{d}/raw.out', f'{d}/raw.err', r.returncode)
def released(r): return any(l.startswith('G0_PAYLOAD') or l.startswith('G0_RESULT') for l in r.stdout.split('\n'))

sql("alter role dpg_audit_reader login password '%s'" % SYN_PW)   # simulates the separate Owner credential step
d, r, why = run_runner()
check('D01 full 18/18 snapshot validates', why is None and 'G0_RUN_COMPLETE 18 of 18' in r.stdout, why or '')
v = A.validate('E3_full.manifest.json', f'{d}/raw.out', f'{d}/raw.err', 0); open(f'{d}/verdict.json', 'w').write(json.dumps(v))
d2, r2c, why2 = run_runner('E3_core.psql', 'E3_core.manifest.json')
check('D02 core 9/9 snapshot validates', why2 is None and 'G0_RUN_COMPLETE 9 of 9' in r2c.stdout, why2 or '')

def gated(label, setup, undo, want_reason, runner='E3_core.psql', manifest='E3_core.manifest.json'):
    sql(setup)
    try: _, rr, w = run_runner(runner, manifest)
    finally: sql(undo)
    check(label, w == want_reason and not released(rr) and 'G0_RUN_COMPLETE' not in rr.stdout, f'got {w}')
gated('D03 TEST contract -> target_contract STOP', "update dpg_control.target_contract set project_name='dongphugia-phase2-preview-290', environment='preview_synthetic'",
      "update dpg_control.target_contract set project_name='dongphugia-runtime', environment='preview'", 'target_contract')
gated('D04 ceiling mismatch -> target_contract STOP', "update dpg_control.target_contract set hard_database_ceiling_bytes=1", "update dpg_control.target_contract set hard_database_ceiling_bytes=367001600", 'target_contract')
gated('D05 contract missing -> target_contract STOP', "create table dpg_control.tc_bak as select * from dpg_control.target_contract; delete from dpg_control.target_contract",
      "insert into dpg_control.target_contract select * from dpg_control.tc_bak; drop table dpg_control.tc_bak", 'target_contract')
gated('D06 writes-not-authorised contract -> STOP', "update dpg_control.target_contract set production_writes_allowed=false", "update dpg_control.target_contract set production_writes_allowed=true", 'target_contract')
gated('D07 swapped brands 1<->2 -> brand_mapping STOP', "update dpg_app.brands set slug='tmp' where id=1; update dpg_app.brands set slug='toto', name='TOTO' where id=2; update dpg_app.brands set slug='inax', name='INAX' where id=1",
      "update dpg_app.brands set slug='tmp' where id=1; update dpg_app.brands set slug='inax', name='INAX' where id=2; update dpg_app.brands set slug='toto', name='TOTO' where id=1", 'brand_mapping')
gated('D08 renamed brand -> brand_mapping STOP', "update dpg_app.brands set name='TOTO VN' where id=1", "update dpg_app.brands set name='TOTO' where id=1", 'brand_mapping')
gated('D09 duplicate TOTO brand row -> brand_mapping STOP', "update dpg_app.brands set name='toto' where id=3", "update dpg_app.brands set name='OTHER' where id=3", 'brand_mapping')
# swap reason token is internal; verify the runner names it SWAPPED (never published)
sql("update dpg_app.brands set slug='tmp' where id=1; update dpg_app.brands set slug='toto', name='TOTO' where id=2; update dpg_app.brands set slug='inax', name='INAX' where id=1")
_, rs, _ = run_runner('E3_core.psql', 'E3_core.manifest.json')
sql("update dpg_app.brands set slug='tmp' where id=1; update dpg_app.brands set slug='inax', name='INAX' where id=2; update dpg_app.brands set slug='toto', name='TOTO' where id=1")
check('D10 swap detected explicitly (G0_BRANDS_FAIL SWAPPED), not inferred', 'G0_BRANDS_FAIL SWAPPED' in rs.stdout)
# executor least privilege (effective rights incl. PUBLIC, MAINTAIN, grant option, column, sequence, membership, secdef)
for lbl, g, u in [('insert grant', 'grant insert on dpg_app.categories to dpg_audit_reader', 'revoke insert on dpg_app.categories from dpg_audit_reader'),
                  ('PG17 MAINTAIN', 'grant maintain on dpg_app.brands to dpg_audit_reader', 'revoke maintain on dpg_app.brands from dpg_audit_reader'),
                  ('PUBLIC write grant', 'grant update on dpg_app.brands to public', 'revoke update on dpg_app.brands from public'),
                  ('column update', 'grant update (name) on dpg_app.brands to dpg_audit_reader', 'revoke update (name) on dpg_app.brands from dpg_audit_reader'),
                  ('select WITH GRANT OPTION', 'grant select on dpg_app.brands to dpg_audit_reader with grant option', 'revoke grant option for select on dpg_app.brands from dpg_audit_reader'),
                  ('sequence usage', 'grant usage on all sequences in schema dpg_app to dpg_audit_reader', 'revoke usage on all sequences in schema dpg_app from dpg_audit_reader'),
                  ('schema CREATE', 'grant create on schema dpg_commerce to dpg_audit_reader', 'revoke create on schema dpg_commerce from dpg_audit_reader'),
                  ('role membership (SET/inherit path)', 'grant dpg_runtime to dpg_audit_reader', 'revoke dpg_runtime from dpg_audit_reader'),
                  ('pg_read_all_data membership', 'grant pg_read_all_data to dpg_audit_reader', 'revoke pg_read_all_data from dpg_audit_reader'),
                  ('SECURITY DEFINER execute', 'grant execute on function dpg_commerce.order_submit(jsonb) to dpg_audit_reader', 'revoke execute on function dpg_commerce.order_submit(jsonb) from dpg_audit_reader'),
                  ('CREATEROLE attribute', 'alter role dpg_audit_reader createrole', 'alter role dpg_audit_reader nocreaterole')]:
    gated(f'D11 executor {lbl} -> executor_not_least_privilege STOP', g, u, 'executor_not_least_privilege')
# insufficient rights / RLS: must fail closed (engine error), never a partial answer
for lbl, g, u in [('missing SELECT on commerce lines', 'revoke select on dpg_commerce.order_lines from dpg_audit_reader', 'grant select on dpg_commerce.order_lines to dpg_audit_reader'),
                  ('missing schema USAGE', 'revoke usage on schema dpg_commerce from dpg_audit_reader', 'grant usage on schema dpg_commerce to dpg_audit_reader'),
                  ('no BYPASSRLS on FORCE-RLS products', 'alter role dpg_audit_reader nobypassrls', 'alter role dpg_audit_reader bypassrls')]:
    sql(g)
    try: _, rr, w = run_runner('E3_core.psql', 'E3_core.manifest.json')
    finally: sql(u)
    check(f'D12 {lbl} -> fail closed, nothing released', w in ('error_or_stderr', 'executor_not_least_privilege') and not released(rr) and rr.returncode != 0 or w == 'executor_not_least_privilege', f'got {w} rc={rr.returncode}')
# exact nine-relation scope and nothing readable/usable outside it (incl. PUBLIC grants and PII schemas)
for lbl, g, u in [('excess SELECT in dpg_commerce (orders)', 'grant select on dpg_commerce.orders to dpg_audit_reader', 'revoke select on dpg_commerce.orders from dpg_audit_reader'),
                  ('column SELECT on a PII table', 'grant usage on schema auth to dpg_audit_reader; grant select (email) on auth.users to dpg_audit_reader', 'revoke select (email) on auth.users from dpg_audit_reader; revoke usage on schema auth from dpg_audit_reader'),
                  ('PUBLIC SELECT on a storage table', 'grant usage on schema storage to public; grant select on storage.objects to public', 'revoke select on storage.objects from public; revoke usage on schema storage from public'),
                  ('PUBLIC write outside the three schemas', 'create table public.e3_tmp(x int); grant insert on public.e3_tmp to public', 'drop table public.e3_tmp'),
                  ('CREATE on the database', 'grant create on database postgres to dpg_audit_reader', 'revoke create on database postgres from dpg_audit_reader'),
                  ('CREATE on public schema via PUBLIC', 'grant create on schema public to public', 'revoke create on schema public from public'),
                  ('non-trigger SECURITY DEFINER in public executable by PUBLIC', "create function public.e3_sd() returns int language sql security definer as 'select 1'", 'drop function public.e3_sd()')]:
    gated(f'D11b {lbl} -> executor_not_least_privilege STOP', g, u, 'executor_not_least_privilege')
# RB1A v2 catches MAINTAIN / grant option / indirect SET-role write path on dpg_backup_reader
sql('grant maintain on dpg_app.brands to dpg_backup_reader; grant select on dpg_app.categories to dpg_backup_reader with grant option; grant dpg_runtime to dpg_backup_reader; grant insert on dpg_app.categories to dpg_runtime')
try:
    rb = build([('RB1A', 3, open('stmts/RB1A.sql').read())])[0]; p = jf({}); open(p, 'w').write(rb)
    rr = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', p], env=local_libpq(), capture_output=True, text=True)
    row = [json.loads(l.split(' ', 2)[2]) for l in rr.stdout.split('\n') if l.startswith('G0_PAYLOAD RB1A')][0]
    app = [x for x in row if x['schema_name'] == 'dpg_app'][0]
    check('D13 RB1A v2 sees MAINTAIN, effective grant option, membership + reachable write path',
          app['relations_writable_incl_maintain'] >= 1 and app['effective_grant_options'] >= 1 and app['reader_memberships'] == 1 and app['reachable_roles'] >= 1 and app['reachable_role_write_paths'] >= 1, json.dumps({k: app[k] for k in ('relations_writable_incl_maintain', 'effective_grant_options', 'reader_memberships', 'reachable_roles', 'reachable_role_write_paths')}))
finally:
    sql('revoke maintain on dpg_app.brands from dpg_backup_reader; revoke grant option for select on dpg_app.categories from dpg_backup_reader; revoke dpg_runtime from dpg_backup_reader; revoke insert on dpg_app.categories from dpg_runtime')
# attempted writes: refused by the engine inside READ ONLY (generator would reject the text; build directly)
for lbl, s in [('nextval on a sequence', "select nextval('dpg_app.products_id_seq') as x, count(*) over () as total_rows limit 2"),
               ('set_config to leave read-only', "select set_config('transaction_read_only','off',true) as x, count(*) over () as total_rows limit 2")]:
    rb = build([('W', 1, s)])[0]; p = jf({}); open(p, 'w').write(rb)
    rr = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', p], env=local_libpq(), capture_output=True, text=True)
    check(f'D14 write attempt ({lbl}) refused, nothing released', rr.returncode != 0 and not released(rr), rr.stderr.strip().split('\n')[0][:90])
# leak: an engine error that quotes a data value goes to stderr; the public line carries only the category
leak = "select (name || '-LEAKCANARY')::int as x, count(*) over () as total_rows from dpg_app.brands limit 4"
rb = build([('LEAK', 3, leak)])[0]; lp = jf({}); open(lp, 'w').write(rb); lm = jf({'statements': [{'id': 'LEAK', 'cap': 3, 'sha256': '0' * 64, 'empty_ok': False}], 'runner_sha256': '0' * 64})
dl, rl, wl = run_runner(lp, lm)
pub = subprocess.run([sys.executable, 'prod_read_audit.py', 'validate', lm, f'{dl}/raw.out', f'{dl}/raw.err', str(rl.returncode)], env=dict(os.environ, AUDIT_PRIVATE_DIR=dl), capture_output=True, text=True)
check('D15 value-bearing error stays private; public line = category only', 'LEAKCANARY' in rl.stderr and 'LEAKCANARY' not in pub.stdout + pub.stderr and pub.stdout.strip() == 'E3 status=FAIL stage=psql reason=error_or_stderr')
dd = tempfile.mkdtemp(dir=T); shutil.copy(f'{d}/raw.out', dd); open(f'{dd}/raw.err', 'w').write('')
open(f'{dd}/raw.out', 'a').write('G0_RUN_COMPLETE spoof\n')
check('D16 extra/spoofed output line refused', stop_reason(A.validate, 'E3_full.manifest.json', f'{dd}/raw.out', f'{dd}/raw.err', 0) in ('unexpected_output_line', 'completion_marker'))
t = open(f'{d}/raw.out').read(); dd2 = tempfile.mkdtemp(dir=T); open(f'{dd2}/raw.err', 'w').write('')
open(f'{dd2}/raw.out', 'w').write(re.sub(r'(G0_PAYLOAD Q03 \[\{)', r'\1"x": 1, ', t, count=1))
check('D17 payload altered after hashing refused', stop_reason(A.validate, 'E3_full.manifest.json', f'{dd2}/raw.out', f'{dd2}/raw.err', 0) == 'payload_hash')
dd3 = tempfile.mkdtemp(dir=T); open(f'{dd3}/raw.err', 'w').write(''); open(f'{dd3}/raw.out', 'w').write('\n'.join(t.split('\n')[:-2]) + '\n')
check('D18 truncated output (no completion marker) refused', stop_reason(A.validate, 'E3_full.manifest.json', f'{dd3}/raw.out', f'{dd3}/raw.err', 0) is not None)
# TLS: verify-full is mandatory and fails before any query when the server/CA/host is wrong
_, rt, _ = run_runner('E3_core.psql', 'E3_core.manifest.json', sslmode='verify-full', root=os.path.join(H, 'tls2/ca.crt'), host='localhost')
check('D19 verify-full refuses a server without TLS', rt.returncode != 0 and not released(rt) and 'SSL' in rt.stderr, rt.stderr.strip()[:80])
sql("alter system set ssl = on"); sql("select pg_reload_conf()")
import time; time.sleep(1)
_, rt, wt = run_runner('E3_core.psql', 'E3_core.manifest.json', sslmode='verify-full', root=os.path.join(H, 'tls2/ca.crt'), host='localhost')
check('D20 verify-full with the pinned CA + exact host succeeds', wt is None, wt or '')
_, rt, _ = run_runner('E3_core.psql', 'E3_core.manifest.json', sslmode='verify-full', root=os.path.join(H, 'tls2/other-ca.crt'), host='localhost')
check('D21 verify-full with a different CA refused', rt.returncode != 0 and not released(rt) and 'certificate' in rt.stderr.lower())
_, rt, _ = run_runner('E3_core.psql', 'E3_core.manifest.json', sslmode='verify-full', root=os.path.join(H, 'tls2/ca.crt'), host='127.0.0.1')
check('D22 verify-full with a hostname mismatch refused', rt.returncode != 0 and not released(rt))
sql("alter system reset ssl"); sql("select pg_reload_conf()")

# ------------------------------------------------------------------ E. sealing: encryption + integrity with disposable keys
kd = tempfile.mkdtemp(dir=T); subprocess.run(['age-keygen', '-o', f'{kd}/k1.txt'], capture_output=True, check=True); subprocess.run(['age-keygen', '-o', f'{kd}/k2.txt'], capture_output=True, check=True)
pub1 = [l.split(': ')[1].strip() for l in open(f'{kd}/k1.txt') if l.startswith('# public key')][0]
sealed = tempfile.mkdtemp(dir=T); psha = A.seal(d, pub1, sealed)
enc = f'{sealed}/evidence.tar.age'; dec = f'{kd}/dec.tar'
ok = subprocess.run(['age', '-d', '-i', f'{kd}/k1.txt', '-o', dec, enc], capture_output=True).returncode == 0
names = subprocess.run(['tar', '-tf', dec], capture_output=True, text=True).stdout.split() if ok else []
check('E01 authorised key decrypts; plaintext digest matches; contents = raw.out/raw.err/verdict.json', ok and A.sha256_file(dec) == psha and sorted(names) == ['raw.err', 'raw.out', 'verdict.json'])
sums = open(f'{sealed}/SHA256SUMS').read()
check('E02 SHA256SUMS matches ciphertext', sums.split()[0] == A.sha256_file(enc))
check('E03 other (unauthorised) key cannot decrypt', subprocess.run(['age', '-d', '-i', f'{kd}/k2.txt', '-o', f'{kd}/x', enc], capture_output=True).returncode != 0)
b = bytearray(open(enc, 'rb').read()); b[-20] ^= 1; open(f'{kd}/t.age', 'wb').write(bytes(b))
check('E04 one-bit ciphertext tamper detected (authenticated decryption fails)', subprocess.run(['age', '-d', '-i', f'{kd}/k1.txt', '-o', f'{kd}/y', f'{kd}/t.age'], capture_output=True).returncode != 0)
check('E05 no plaintext in the upload set', sorted(os.listdir(sealed)) == ['SHA256SUMS', 'evidence.tar.age'] and b'G0_PAYLOAD' not in open(enc, 'rb').read())
check('E06 bad recipient refused at approval-file load', stop_reason(A.load_approval, approval(recipient='age1notakey')[0]) == 'recipient_invalid')
pd = tempfile.mkdtemp(dir=T); shutil.copy(f'{d}/raw.out', pd); A.destroy(pd)
check('E07 Mode P / cleanup destroys the private dir', not os.path.exists(pd))

# ------------------------------------------------------------------ F. workflow static contract + merge side effects
wf = yaml.safe_load(open('prod-read-audit.yml')); on = wf.get(True, wf.get('on'))
txt = open('prod-read-audit.yml').read()
check('F01 manual dispatch only, zero inputs', list(on) == ['workflow_dispatch'] and not (on['workflow_dispatch'] or {}).get('inputs'))
check('F02 top-level permissions empty; jobs read-only', wf['permissions'] == {} and all(set(j['permissions'].values()) == {'read'} for j in wf['jobs'].values()))
check('F03 serialized, no cancel', wf['concurrency'] == {'group': 'prod-read-audit', 'cancel-in-progress': False})
check('F04 secret referenced exactly once, only in the no-connection validation step; the connect step has no secret env', txt.count('secrets.') == 1 and 'PROD_READ_AUDIT_DATABASE_URL' in str([s.get('env') for s in wf['jobs']['audit']['steps'] if s.get('name') == 'Validate the credential shape (no connection)']) and not [s for s in wf['jobs']['audit']['steps'] if s.get('name') == A.CRED_STEP and s.get('env')])
check('F05 environment only on audit job; gate has no secret/environment', wf['jobs']['audit']['environment'] == 'prod-read-audit' and 'environment' not in wf['jobs']['gate'])
check('F06 checkout pinned by SHA, persist-credentials false, exact github.sha', all(s['uses'].split('@')[1].__len__() == 40 and s['with']['persist-credentials'] is False for j in wf['jobs'].values() for s in j['steps'] if 'checkout' in s.get('uses', '')))
check('F07 artifact retention 1 day, ciphertext paths only', 'retention-days: 1' in txt and 'raw.out' not in txt.split('upload-artifact')[1])
check('F08 no xtrace, no echo of the secret variable', 'set -x' not in txt.replace('set +x', '') and not re.search(r'echo[^\n]*AUDIT_DATABASE_URL', txt))
check('F09 rerun guard in job condition', "github.run_attempt == 1" in txt)
lanes = subprocess.run(['node', '-e', "import('" + os.environ['REPO_ROOT'] + "/scripts/release/risk-lane.mjs').then(m=>{for (const p of process.argv.slice(1)) console.log(p, m.laneForPath(p))})",
                        '.github/workflows/prod-read-audit.yml', 'scripts/audit/prod_read_audit.py', 'release/audit/E3_full.psql', 'release/audit/prod-read-audit.json',
                        'release/plans/prod-audit-reader/001-create-audit-reader.sql', 'supabase/m5-production/002_prod_read_audit_role.sql', 'docs/ops/prod-read-audit.md'],
                       capture_output=True, text=True).stdout
print(lanes.strip())
check('F10 risk lane from source: workflow/scripts = extended (auto M4 verify runs on merge), role SQL = full', 'prod-read-audit.yml extended' in lanes and '001-create-audit-reader.sql full' in lanes and 'prod-read-audit.md none' in lanes)

# G. #511 plan prod-audit-reader on the non-superuser operator e3_op (Supabase-like): rollback, idempotency, re-apply
PL = os.path.join(H, 'plan/prod-audit-reader')
OP = ['psql', '-h', '127.0.0.1', '-p', '54331', '-U', 'e3_op', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1']
def op_file(p): r = subprocess.run(OP + ['-f', p], capture_output=True, text=True); return r.returncode, r.stdout.strip(), r.stderr.strip()
def memberships(): return sql("select string_agg(r.rolname||':'||m.set_option, ',' order by r.rolname) from pg_auth_members m join pg_roles r on r.oid=m.roleid where m.member='e3_op'::regrole").strip()
before = memberships()
rc, out, err = op_file(f'{PL}/001-create-audit-reader.rollback.sql')
gone = sql("select count(*) from pg_roles where rolname='dpg_audit_reader'").strip()
check('G01 rollback as operator drops the role, revokes every grant, leaves no temporary owner membership', rc == 0 and gone.split()[2] == '0' and 'dpg_audit_reader' not in memberships() and 'dpg_commerce_owner:f' in memberships(), err[:100])
rc2, _, err2 = op_file(f'{PL}/001-create-audit-reader.rollback.sql')
check('G02 rollback is idempotent (no role -> no-op)', rc2 == 0, err2[:100])
rc, pre, _ = op_file(f'{PL}/001-create-audit-reader.pre.sql')
check('G03 precheck true again after rollback', pre == 't')
ap_sql = os.path.join(T, 'apply.sql'); open(ap_sql, 'w').write('begin;\n' + open(f'{PL}/001-create-audit-reader.sql').read() + "\nselect (\n" + open(f'{PL}/001-create-audit-reader.post.sql').read() + "\n) as post_ok;\ncommit;\n")
rc, out, err = op_file(ap_sql)
check('G04 forward + postcheck in one transaction as non-superuser operator', rc == 0 and out.split()[-1] == 't' and 'dpg_commerce_owner:f' in memberships(), err[:120])
rc, pre, _ = op_file(f'{PL}/001-create-audit-reader.pre.sql')
check('G05 precheck false once the role exists (no double apply)', pre == 'f')
bad = os.path.join(T, 'apply_bad.sql'); open(bad, 'w').write(open(ap_sql).read())
rc, out, err = op_file(bad)
check('G06 second forward apply aborts atomically (division-by-zero guard), no change', rc != 0 and 'division by zero' in err)
sql("alter role dpg_audit_reader login password '%s'" % SYN_PW)
_, rr, w = run_runner()
check('G07 full runner 18/18 after the plan-created role', w is None, w or '')
shutil.rmtree(T, ignore_errors=True)
n_ok = sum(1 for _, ok in results if ok)
print(f'\nE3 SYNTHETIC TESTS: {n_ok}/{len(results)} PASS')
sys.exit(0 if n_ok == len(results) else 1)
