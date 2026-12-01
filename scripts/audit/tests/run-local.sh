#!/usr/bin/env bash
# LOCAL ONLY synthetic test of the E3 audit lane (never touches a hosted database). Prerequisites:
#   a disposable PostgreSQL 17 on 127.0.0.1:54331, superuser `supabase_admin`, database `postgres` loaded with the synthetic
#   G0 fixture (Jira DPG-47 attachment 10049, fixture_g0.sql) and then scripts/audit/tests/fixture_overlay.sql; the plan
#   release/plans/prod-audit-reader applied as role e3_op; pg_hba line "host postgres dpg_audit_reader 127.0.0.1/32 scram-sha-256"
#   first; server.crt/server.key from $WORK/tls2 copied into the data directory (ssl is toggled by the tests). Needs psql, age, node.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; export REPO_ROOT="$ROOT"
WORK="${E3_WORK:-$(mktemp -d)}"; mkdir -p "$WORK/plan" "$WORK/tls2"
cp "$ROOT"/scripts/audit/{prod_read_audit.py,runner_lib3.py,preflight_v3.sql} "$WORK/"
cp "$ROOT/scripts/audit/lint_runner.py" "$WORK/lint3.py"; cp "$ROOT/scripts/audit/gen_runner.py" "$WORK/gen3.py"
cp -r "$ROOT/release/audit/stmts" "$WORK/stmts"; cp "$ROOT"/release/audit/E3_full.{psql,manifest.json} "$WORK/"
# #597: the executed plan was removed from main after its rollback (README kept); the suite reads it from the last commit that had it.
mkdir -p "$WORK/plan/prod-audit-reader" && git -C "$ROOT" archive 672762b6299d7422628a0df302811511326e68f6 release/plans/prod-audit-reader | tar -x -C "$WORK/plan/prod-audit-reader" --strip-components=3; cp "$ROOT/.github/workflows/prod-read-audit.yml" "$WORK/"
cp "$ROOT/scripts/audit/tests/test_prod_read_audit.py" "$WORK/test_e3.py"
cd "$WORK"
STMTS=stmts python3 gen3.py E3_core.psql E3_core.manifest.json Q02:200 Q03:120 Q04:300 Q05:150 Q11:300 Q12:60 Q13:20 Q16:60 Q17:7000 >/dev/null
if [ ! -f tls2/ca.crt ]; then (cd tls2 && openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 2 -subj /CN=e3-test-ca 2>/dev/null \
  && openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj /CN=localhost 2>/dev/null && printf 'subjectAltName=DNS:localhost\n' > ext \
  && openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 2 -extfile ext 2>/dev/null \
  && openssl req -x509 -newkey rsa:2048 -nodes -keyout other.key -out other-ca.crt -days 2 -subj /CN=other-ca 2>/dev/null); fi
python3 test_e3.py
