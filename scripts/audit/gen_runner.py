#!/usr/bin/env python3
"""G0 runner v2 generator: gen_runner.py <out.psql> <out.manifest.json> NAME:CAP ... (statement text from $STMTS/NAME.sql, default stmts/)"""
import hashlib, json, os, re, sys
from runner_lib3 import build
out_psql, out_man, *specs = sys.argv[1:]
d=os.environ.get('STMTS','stmts'); items=[]
for sp in specs:
    parts=sp.split(':'); name, cap = parts[0], int(parts[1]); empty_ok = len(parts)>2 and parts[2]=='E'
    stmt=open(f'{d}/{name}.sql').read().strip().rstrip(';')
    assert re.match(r'(?is)^\s*(select|with)\b', stmt), name
    assert re.search(rf'(?i)limit {cap+1}\s*$', stmt), f'{name}: statement must end with limit {cap+1}'
    scrub=re.sub(r"'(?:[^']|'')*'", "''", re.sub(r'--[^\n]*', '', stmt))
    kw=re.search(r'(?i)\b(insert|update|delete|truncate|alter|create|drop|grant|revoke|copy|call|merge|vacuum|reindex|cluster|refresh|lock|notify|listen|reset)\b', scrub)
    assert not kw, f'{name}: write keyword {kw.group(0)!r}'
    items.append((name, cap, stmt, empty_ok))
text, man = build(items)
open(out_psql,'w').write(text)
json.dump({'statements':man,'runner_sha256':hashlib.sha256(text.encode()).hexdigest()}, open(out_man,'w'), indent=1)
print(out_psql, len(text), 'bytes; runner sha256', hashlib.sha256(text.encode()).hexdigest()[:16])
