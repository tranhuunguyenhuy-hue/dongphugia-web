#!/usr/bin/env python3
"""E3 one-shot Production read-only audit wrapper (PROPOSED: scripts/audit/prod_read_audit.py). Python stdlib only.

Subcommands (no free-form input; every value is pinned in the repo or taken from the GitHub runtime):
  approve  <approval.json> <comments.json> <runs.json> <main_head_sha>   gate: exact SHA/digest/target GO; runs.json = this SHA's runs + jobs
  pins     <approval.json> <runner.psql> <manifest.json> <ca.crt>        byte pins + byte-exact runner regeneration
  target                                                                 parse $AUDIT_DATABASE_URL -> private libpq files
  validate <manifest.json> <raw.out> <raw.err> <exit_code>               fail-closed result validation -> verdict.json
  seal     <private_dir> <recipient|-> <out_dir>                         age-encrypt evidence or destroy it (Mode P)
Public stdout carries ONLY lines starting 'E3 ' with status/stage/reason category, SHAs and digests. Never values, rows,
role/host/connection details, SQL text or raw errors (they stay in the 0700 private dir and are encrypted or destroyed).
"""
import hashlib, json, os, re, shutil, subprocess, sys
from urllib.parse import urlsplit, unquote

PROJECT_REF = 'bonxyxluzlxfkdetryoo'
AUDIT_ROLE = 'dpg_audit_reader'
POOLER_HOST = 'aws-0-ap-southeast-1.pooler.supabase.com'   # Supavisor SESSION mode (5432). 6543 = transaction pooler: refused.
POOLER_PORT = '5432'
CA_SHA256 = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'   # scripts/backup/certificates/supabase-prod-ca-2021.crt
REPO = 'tranhuunguyenhuy-hue/dongphugia-web'
OWNER = 'tranhuunguyenhuy-hue'
WORKFLOW_PATH = '.github/workflows/prod-read-audit.yml'
HEX64 = re.compile(r'^[0-9a-f]{64}$'); SHA40 = re.compile(r'^[0-9a-f]{40}$')


class Stop(Exception):
    def __init__(self, stage, reason): super().__init__(f'{stage}:{reason}'); self.stage, self.reason = stage, reason


def say(status, stage, **kv):
    extra = ''.join(f' {k}={v}' for k, v in kv.items() if re.fullmatch(r'[A-Za-z0-9_.:=-]{1,80}', str(v)))
    print(f'E3 status={status} stage={stage}{extra}', flush=True)


def sha256_file(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()


def load_approval(p):
    a = json.load(open(p))
    need = {'approval_issue': int, 'scope': str, 'runner_sha256': str, 'manifest_sha256': str, 'target_ref': str, 'recipient': str}
    if set(a) != set(need) or any(not isinstance(a[k], t) for k, t in need.items()): raise Stop('approval', 'approval_file_shape')
    if a['scope'] not in ('full', 'core') or not HEX64.match(a['runner_sha256']) or not HEX64.match(a['manifest_sha256']): raise Stop('approval', 'approval_file_values')
    if a['target_ref'] != PROJECT_REF: raise Stop('approval', 'target_ref_not_production')
    if a['recipient'] and not re.fullmatch(r'age1[02-9ac-hj-np-z]{58}', a['recipient']): raise Stop('approval', 'recipient_invalid')
    return a


# ---------------------------------------------------------------- approve (gate job: no secret, no environment)
def approve(approval_p, comments_p, runs_p, main_head, env=os.environ):
    a = load_approval(approval_p)
    sha, run_id = env.get('GITHUB_SHA', ''), env.get('GITHUB_RUN_ID', '')
    checks = [(env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch', 'event_not_manual'),
              (env.get('GITHUB_REPOSITORY') == REPO, 'repository'),
              (env.get('GITHUB_REF') == 'refs/heads/main', 'ref_not_main'),
              (env.get('GITHUB_ACTOR') == OWNER and env.get('GITHUB_TRIGGERING_ACTOR') == OWNER, 'actor'),
              (env.get('GITHUB_RUN_ATTEMPT') == '1', 'rerun_refused'),
              (env.get('GITHUB_WORKFLOW_REF', '').startswith(f'{REPO}/{WORKFLOW_PATH}@refs/heads/main'), 'workflow_ref'),
              (bool(SHA40.match(sha)) and sha == main_head, 'sha_not_main_head')]
    for ok, reason in checks:
        if not ok: raise Stop('approve', reason)
    go_line = f'AUDIT-GO {sha} {a["manifest_sha256"]} {PROJECT_REF} {a["scope"]}'
    revoke = re.compile(rf'^(AUDIT-NO-GO|AUDIT-GO-REVOKE) {sha}\s*$')
    gos, revoked = [], False
    for c in json.load(open(comments_p)):
        if (c.get('user') or {}).get('login') != OWNER: continue          # only the Owner account (shared-login limit: see packet)
        lines = (c.get('body') or '').replace('\r', '').split('\n')
        if any(revoke.match(l) for l in lines): revoked = True
        if c.get('created_at') != c.get('updated_at'): continue           # an edited comment can only revoke, never approve
        if sum(1 for l in lines if l.rstrip() == go_line) == 1: gos.append(c['id'])
    if revoked: raise Stop('approve', 'go_revoked')
    if len(gos) != 1: raise Stop('approve', 'go_missing_or_ambiguous')
    for r in json.load(open(runs_p)):                                      # runs of THIS workflow for this SHA, each with its jobs
        if str(r.get('id')) == run_id or r.get('head_sha') != sha: continue
        if r.get('status') != 'completed': raise Stop('approve', 'concurrent_run')
        if prior_run_reached_credential(r): raise Stop('approve', 'replay_after_connection')
    return a


AUDIT_JOB = 'One read-only snapshot (environment prod-read-audit)'
CRED_STEP = 'Audit (the only step that connects)'


def prior_run_reached_credential(run):
    """True (block) if an earlier run of this SHA may have connected, or if that cannot be shown. A run that never started the connect
    step (gate failed, review rejected, cancelled while waiting, credential shape refused before any connection) does not consume the
    GO; a run that started the connect step does, cancelled or not."""
    jobs = run.get('jobs')
    if not isinstance(jobs, list) or not jobs: return True                  # unknown -> fail closed
    for j in jobs:
        if j.get('name') != AUDIT_JOB: continue
        steps = j.get('steps')
        if not isinstance(steps, list): return True
        if not steps:
            if j.get('conclusion') in ('skipped', 'cancelled', 'failure') and not j.get('runner_name'): continue   # never ran on a runner
            return True
        for s in steps:
            if s.get('name') == CRED_STEP and s.get('conclusion') != 'skipped' and (s.get('status') != 'pending' or s.get('started_at')): return True
        if j.get('status') != 'completed': return True
    return False


# ---------------------------------------------------------------- pins (before any secret is read)
def pins(approval_p, runner_p, manifest_p, ca_p, lint=None):
    a = load_approval(approval_p)
    if sha256_file(ca_p) != CA_SHA256: raise Stop('pins', 'ca_changed')
    if sha256_file(manifest_p) != a['manifest_sha256']: raise Stop('pins', 'manifest_digest_mismatch')
    m = json.load(open(manifest_p))
    if sha256_file(runner_p) != a['runner_sha256'] or m.get('runner_sha256') != a['runner_sha256']: raise Stop('pins', 'runner_digest_mismatch')
    want = 18 if a['scope'] == 'full' else 9
    if len(m.get('statements', [])) != want: raise Stop('pins', 'scope_size')
    if lint is not None and subprocess.run([sys.executable, lint, runner_p, manifest_p], capture_output=True).returncode != 0:
        raise Stop('pins', 'runner_not_byte_exact_regeneration')
    return a, m


# ---------------------------------------------------------------- target (secret -> private libpq files; nothing printed)
def target(url, private_dir, ca_p):
    try: u = urlsplit(url or '')
    except ValueError: raise Stop('target', 'unparseable')
    try: port = u.port
    except ValueError: raise Stop('target', 'port')
    user, pw = unquote(u.username or ''), unquote(u.password or '')
    checks = [(u.scheme in ('postgresql', 'postgres'), 'scheme'), (u.hostname == POOLER_HOST, 'host_not_session_pooler'),
              (str(port) == POOLER_PORT, 'port_not_session_mode'), (u.path == '/postgres', 'database'),
              (not u.query and not u.fragment, 'url_options_refused'), (user == f'{AUDIT_ROLE}.{PROJECT_REF}', 'role_or_project_ref'),
              (len(pw) >= 20, 'password_too_short'), (':' not in pw and '\\' not in pw and not any(c.isspace() for c in pw), 'password_chars')]
    for ok, reason in checks:
        if not ok: raise Stop('target', reason)
    os.makedirs(private_dir, mode=0o700, exist_ok=True); os.chmod(private_dir, 0o700)
    shutil.copyfile(ca_p, os.path.join(private_dir, 'root.crt'))
    pgpass = os.path.join(private_dir, '.pgpass')
    fd = os.open(pgpass, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f: f.write(f'{POOLER_HOST}:{POOLER_PORT}:postgres:{user}:{pw}\n')
    envf = os.path.join(private_dir, 'libpq.env')
    fd = os.open(envf, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:   # no password here; libpq reads it from PGPASSFILE only
        f.write('\n'.join([f'PGHOST={POOLER_HOST}', f'PGPORT={POOLER_PORT}', 'PGDATABASE=postgres', f'PGUSER={user}',
                           'PGSSLMODE=verify-full', 'PGSSLROOTCERT=/run/audit/root.crt', 'PGPASSFILE=/run/audit/.pgpass',
                           'PGAPPNAME=dpg-prod-read-audit', 'PGCONNECT_TIMEOUT=10', 'PGTARGETSESSIONATTRS=any', 'PGGSSENCMODE=disable']) + '\n')
    return envf


# ---------------------------------------------------------------- validate (fail closed on anything unexpected)
ALLOWED = re.compile(r'^(G0_SELF_LEAST_PRIVILEGE_PASS$|G0_(PREFLIGHT_PASS|TARGET_PASS|BRANDS_PASS|OK|RESULT|PAYLOAD|RUN_COMPLETE) )')
STOPS = re.compile(r'^G0_(PREFLIGHT_FAIL|TARGET_FAIL|BRANDS_FAIL|SELF_LEAST_PRIVILEGE_FAIL|STOP)\b')


def validate(manifest_p, out_p, err_p, exit_code):
    m = json.load(open(manifest_p)); ids = [s['id'] for s in m['statements']]
    out = open(out_p, encoding='utf-8', errors='replace').read().split('\n'); err = open(err_p, encoding='utf-8', errors='replace').read()
    if out and out[-1] == '': out = out[:-1]
    stop = next((l for l in out if STOPS.match(l)), None)
    if stop:   # gate names are fixed tokens from the pinned runner; their parameters are never published
        raise Stop('sql_gate', {'G0_PREFLIGHT_FAIL': 'session_preflight', 'G0_TARGET_FAIL': 'target_contract', 'G0_BRANDS_FAIL': 'brand_mapping',
                                'G0_SELF_LEAST_PRIVILEGE_FAIL': 'executor_not_least_privilege'}.get(stop.split()[0], 'statement_bounds'))
    if int(exit_code) != 0 or err.strip(): raise Stop('psql', 'error_or_stderr')
    if any(not ALLOWED.match(l) for l in out): raise Stop('validate', 'unexpected_output_line')
    head = ['G0_PREFLIGHT_PASS', 'G0_TARGET_PASS', 'G0_BRANDS_PASS', 'G0_SELF_LEAST_PRIVILEGE_PASS']
    if [l.split()[0] for l in out[:4]] != head or out[1] != 'G0_TARGET_PASS production_contract=exact' or out[2] != 'G0_BRANDS_PASS 1=TOTO 2=INAX':
        raise Stop('validate', 'preflight_sequence')
    oks = [l.split()[1] for l in out if l.startswith('G0_OK ')]
    if oks != ids: raise Stop('validate', 'statement_sequence')
    res = {l.split()[1]: l for l in out if l.startswith('G0_RESULT ')}; pay = {}
    for l in out:
        if l.startswith('G0_PAYLOAD '):
            _, i, body = l.split(' ', 2)
            if i in pay: raise Stop('validate', 'payload_duplicate')
            pay[i] = body
    if set(res) != set(ids) or set(pay) != set(ids): raise Stop('validate', 'result_set')
    agg = []
    for s in m['statements']:
        r = dict(kv.split('=', 1) for kv in res[s['id']].split()[2:])
        body = pay[s['id']]
        if r.get('stmt_sha256') != s['sha256']: raise Stop('validate', 'statement_hash')
        if hashlib.sha256(body.encode()).hexdigest() != r.get('sha256'): raise Stop('validate', 'payload_hash')
        rows = json.loads(body); n = int(r['rows'])
        if len(rows) != n or n > s['cap'] or n != int(r['total']) or (n == 0 and not s.get('empty_ok')): raise Stop('validate', 'row_bounds')
        agg.append({'id': s['id'], 'rows': n, 'payload_sha256': r['sha256'], 'stmt_sha256': s['sha256']})
    if out[-1] != f'G0_RUN_COMPLETE {len(ids)} of {len(ids)} statements executed once, validated, rolled back, released':
        raise Stop('validate', 'completion_marker')
    verdict = {'statements': agg, 'runner_sha256': m['runner_sha256']}
    verdict['evidence_sha256'] = hashlib.sha256(json.dumps(verdict, sort_keys=True).encode()).hexdigest()
    return verdict


# ---------------------------------------------------------------- seal (encrypt for the authorised recipient, or destroy)
def destroy(private_dir):
    for root, _, files in os.walk(private_dir):
        for f in files:
            p = os.path.join(root, f)
            subprocess.run(['shred', '-u', p], capture_output=True)
            if os.path.exists(p): os.remove(p)
    shutil.rmtree(private_dir, ignore_errors=True)


def seal(private_dir, recipient, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    plain = [os.path.join(private_dir, f) for f in ('raw.out', 'raw.err', 'verdict.json') if os.path.exists(os.path.join(private_dir, f))]
    if recipient == '-':
        return None   # Mode P: nothing leaves the runner; only the public verdict digest remains
    tarp = os.path.join(private_dir, 'evidence.tar')
    subprocess.run(['tar', '-cf', tarp, '-C', private_dir] + [os.path.basename(p) for p in plain], check=True)
    plain_sha = sha256_file(tarp); enc = os.path.join(out_dir, 'evidence.tar.age')
    r = subprocess.run(['age', '-r', recipient, '-o', enc, tarp], capture_output=True)
    if r.returncode != 0 or not os.path.exists(enc): raise Stop('seal', 'encryption_failed')
    with open(enc, 'rb') as f:
        if f.read(21) != b'age-encryption.org/v1': raise Stop('seal', 'not_age_ciphertext')
    with open(os.path.join(out_dir, 'SHA256SUMS'), 'w') as f:
        f.write(f'{sha256_file(enc)}  evidence.tar.age\n{plain_sha}  evidence.tar (plaintext, inside the ciphertext)\n')
    return plain_sha


def main(argv):
    cmd, args = argv[1], argv[2:]
    priv = os.environ.get('AUDIT_PRIVATE_DIR', '')
    try:
        if cmd == 'approve':
            a = approve(*args); say('PASS', 'approve', scope=a['scope'], manifest=a['manifest_sha256'][:16])
        elif cmd == 'pins':
            a, _ = pins(*args[:4], lint=args[4] if len(args) > 4 else None); say('PASS', 'pins', runner=a['runner_sha256'][:16], manifest=a['manifest_sha256'][:16])
        elif cmd == 'target':
            target(os.environ.get('AUDIT_DATABASE_URL'), priv, args[0]); say('PASS', 'target', project=PROJECT_REF, mode='session_5432_verify_full')
        elif cmd == 'validate':
            v = validate(*args)
            fd = os.open(os.path.join(priv, 'verdict.json'), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, 'w') as f: json.dump(v, f, indent=1)
            say('PASS', 'validate', statements=f'{len(v["statements"])}of{len(v["statements"])}', evidence=v['evidence_sha256'])
        elif cmd == 'seal':
            s = seal(*args); say('PASS', 'seal', mode='P_destroyed' if s is None else 'E_encrypted', plaintext=(s or 'none')[:16])
        else:
            raise Stop('cli', 'unknown_subcommand')
    except Stop as e:
        say('FAIL', e.stage, reason=e.reason); return 1
    except Exception:
        say('FAIL', cmd, reason='internal_error'); return 1   # never print the exception text: it may contain values
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
