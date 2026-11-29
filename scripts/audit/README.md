# E3 one-shot Production read-only audit (DPG-47, #532)

- `.github/workflows/prod-read-audit.yml` — manual only, `main` only, no inputs; inert until the Owner creates environment
  `prod-read-audit` (required reviewer, `main` only, no admin bypass) and its secret `PROD_READ_AUDIT_DATABASE_URL`.
- `release/audit/prod-read-audit.json` — the only variable data: approval issue, scope, runner + manifest SHA256, target ref, R1 age recipient.
- `release/audit/E3_full.psql` — 18 pinned statements in one REPEATABLE READ READ ONLY snapshot, rolled back; byte-exact regeneration
  `STMTS=release/audit/stmts python3 scripts/audit/gen_runner.py <out.psql> <out.json> <ID:CAP[:E] …>` (order/caps in the manifest).
- `scripts/audit/prod_read_audit.py` — gate (`AUDIT-GO <sha> <manifest sha256> bonxyxluzlxfkdetryoo full`, no rerun, a run that reached
  the credential step consumes the SHA, cancelled-before-connect does not), byte pins, target binding (session pooler 5432, exact
  `dpg_audit_reader.<ref>`, verify-full + pinned CA), fail-closed validation, age sealing. Public log: `E3 status=…` lines only.
- The role comes from release plan `release/plans/prod-audit-reader` (#511 lanes). LOGIN/password is a separate Owner credential step.
- Tests: `scripts/audit/tests/run-local.sh` (LOCAL ONLY, disposable PostgreSQL 17 + synthetic fixture; never a hosted database).
