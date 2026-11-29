#!/usr/bin/env python3
import hashlib, re
import os
PRE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'preflight_v3.sql')).read()

def build(items):
    """items: list of (name, cap, stmt_text). Returns (runner_text, manifest_statements)."""
    man=[]; body=[PRE]
    for it in items:
        name, cap, stmt = it[0], it[1], it[2]; empty_ok = len(it) > 3 and it[3]
        stmt=stmt.strip().rstrip(';')
        sha=hashlib.sha256((stmt+'\n').encode()).hexdigest()
        man.append({'id':name,'cap':cap,'sha256':sha,'bytes':len(stmt)+1,'empty_ok':bool(empty_ok)})
        n=name.lower()
        body.append(f"-- {name}  cap {cap}  stmt-sha256 {sha}" + (" empty-ok" if empty_ok else ""))
        body.append(f"with q as (\n{stmt}\n)\nselect " + (f"(count(*) <= {cap} and (count(*) = 0 or count(*) = max(total_rows)))" if empty_ok else f"(count(*) between 1 and {cap} and count(*) = max(total_rows))") + f" as ok, count(*) as n, coalesce(max(total_rows),0) as t,\n"
                    f"       coalesce(jsonb_agg(to_jsonb(q) order by to_jsonb(q)::text), '[]'::jsonb)::text as payload,\n"
                    f"       encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(q) order by to_jsonb(q)::text), '[]'::jsonb)::text, 'UTF8')), 'hex') as sha\nfrom q\n\\gset {n}_")
        body.append(f"\\if :{n}_ok\n\\echo G0_OK {name} :{n}_n :{n}_t\n\\else\n\\echo G0_STOP {name} rows=:{n}_n total=:{n}_t\nROLLBACK;\n\\quit\n\\endif")
    body.append("select pg_current_xact_id_if_assigned() is null as ok \\gset nowrite_\n\\if :nowrite_ok\n\\else\n\\echo G0_STOP write_detected\nROLLBACK;\n\\quit\n\\endif\nROLLBACK;")
    for m in man:
        n=m['id'].lower()
        body.append(f"\\echo G0_RESULT {m['id']} rows=:{n}_n total=:{n}_t sha256=:{n}_sha stmt_sha256={m['sha256']}")
        body.append(f"\\echo G0_PAYLOAD {m['id']} :{n}_payload")
    body.append(f"\\echo G0_RUN_COMPLETE {len(man)} of {len(man)} statements executed once, validated, rolled back, released")
    return '\n'.join(body)+'\n', man
