#!/usr/bin/env python3
"""Static verifier for a generated G0 runner v2: <runner.psql> <manifest.json>. Exit 0 = accepted. Prints reasons on rejection."""
import hashlib, json, re, sys
from runner_lib3 import build
rp, mp = sys.argv[1:3]
t=open(rp).read(); m=json.load(open(mp)); errs=[]
ALLOWED={'set','gset','if','else','endif','echo','quit'}
for ln in t.split('\n'):
    mm=re.match(r'^\\([A-Za-z!?]+)', ln)
    if mm and mm.group(1) not in ALLOWED: errs.append(f'meta-command not allowed: \\{mm.group(1)}')
if re.search(r'\\g(?![a-z])|\\copy|\\o\b|\\i\b|\\!|\\w\b|\\lo_', t): errs.append('forbidden meta/escape token present')
from runner_lib3 import PRE
first=t[:len(PRE)] if t.startswith(PRE) else t.split('\n-- ',1)[0]
if not first.startswith('\\set ON_ERROR_STOP on\nBEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'): errs.append('preflight head altered')
for must in ("SET LOCAL statement_timeout = '15s';","SET LOCAL lock_timeout = '2s';","SET LOCAL row_security = off;","\\echo G0_PREFLIGHT_FAIL\nROLLBACK;\n\\quit"):
    if must not in first: errs.append('preflight element missing: '+must.split('\n')[0])
pos=-1
for s in m['statements']:
    hdr=f"-- {s['id']}  cap {s['cap']}  stmt-sha256 {s['sha256']}" + (" empty-ok" if s.get("empty_ok") else "")
    c=t.count(hdr)
    if c!=1: errs.append(f"{s['id']}: header occurs {c}x"); continue
    i=t.index(hdr)
    if i<pos: errs.append(f"{s['id']}: out of order")
    pos=i
    mm=re.search(r'with q as \(\n(.*?)\n\)\nselect \(count\(\*\) (?:between 1 and|<=) (\d+) and', t[i:], re.S)
    if not mm: errs.append(f"{s['id']}: wrapper altered"); continue
    if hashlib.sha256((mm.group(1)+'\n').encode()).hexdigest()!=s['sha256']: errs.append(f"{s['id']}: statement text differs from pinned hash")
    if int(mm.group(2))!=s['cap']: errs.append(f"{s['id']}: cap differs")
if len(re.findall(r'(?m)^with q as \(', t))!=len(m['statements']): errs.append('number of executed statements differs from manifest')
rb=[mm.start() for mm in re.finditer(r'(?m)^ROLLBACK;$', t)]
last_rb=max(rb) if rb else -1
for mm in re.finditer(r'(?m)^\\echo G0_(RESULT|PAYLOAD)', t):
    if mm.start()<last_rb: errs.append('result released before the final ROLLBACK'); break
if t.count('G0_RUN_COMPLETE')!=1 or not t.rstrip().split('\n')[-1].startswith('\\echo G0_RUN_COMPLETE'): errs.append('success marker not unique/last')
if 'pg_current_xact_id_if_assigned() is null' not in t: errs.append('no-write proof missing')
if len(re.findall(r'(?m)^\\echo G0_STOP .*\nROLLBACK;\n\\quit', t))<len(m['statements'])+1: errs.append('missing stop gates')
for g in ('G0_TARGET_FAIL :tc_reason','G0_BRANDS_FAIL :brand_reason','G0_SELF_LEAST_PRIVILEGE_FAIL'):
    if '\\echo '+g+'\nROLLBACK;\n\\quit' not in t: errs.append('gate missing: '+g)
from runner_lib3 import PRE
if not t.startswith(PRE): errs.append('preflight v3 differs from the pinned preflight bytes')
# strongest check: the runner must equal the byte-exact regeneration from the statements it contains (no stray SQL, no edited wrapper/gate)
try:
    stmts=re.findall(r'(?ms)^-- (\S+)  cap (\d+)  stmt-sha256 [0-9a-f]{64}( empty-ok)?\nwith q as \(\n(.*?)\n\)\nselect \(count', t)
    rebuilt,_=build([(n,int(c),s,bool(e)) for n,c,e,s in stmts])
    if rebuilt!=t: errs.append('runner differs from the byte-exact regeneration of its statements (stray or altered text)')
except Exception as e: errs.append('regeneration failed: '+str(e))
for e in errs: print('REJECT:', e)
print('ACCEPT' if not errs else 'REJECTED'); sys.exit(1 if errs else 0)
