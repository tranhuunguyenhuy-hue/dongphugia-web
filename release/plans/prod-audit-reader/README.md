# Plan `prod-audit-reader` — DPG-47 E3 (#532)

Temporary dedicated reader for the one-shot Production read-only audit (`.github/workflows/prod-read-audit.yml`).

- **Forward** (`create-audit-reader`, privileged): `dpg_audit_reader` NOLOGIN, BYPASSRLS (accepted residual, Jira 10487), NOINHERIT,
  member of no role, connection limit 1, `default_transaction_read_only=on`, `statement_timeout=15s`, `idle_in_transaction_session_timeout=30s`;
  USAGE on `dpg_app`, `dpg_commerce`, `dpg_control`; SELECT on exactly `dpg_control.target_contract`, `dpg_app.{brands,categories,products,
  product_source_mappings,order_items,quote_items}`, `dpg_commerce.{order_lines,quote_lines}`. Grants are made as each object's owner
  (temporary owner membership only where the operator has ADMIN but no SET, revoked in the same transaction).
- **Precheck**: exactly one target contract (Production or TEST), role absent, the nine relations present, operator has CREATEROLE +
  BYPASSRLS and SET/ADMIN on every owner. The forward SQL re-evaluates it atomically (division-by-zero guard).
- **Postcheck**: exact attributes and settings, no membership, readable relations in `dpg_%`/`public`/`auth`/`storage` = exactly the nine,
  no write/MAINTAIN/grant option/CREATE anywhere, no database CREATE, no non-trigger SECURITY DEFINER execute in `dpg_%`/`public`.
- **Rollback** (ROLLBACK-GO): login off, every grant revoked by its owner, role dropped; idempotent.
- **Not in this plan**: the password/LOGIN (Owner credential action), the audit itself (#532 `AUDIT-GO`), anything for #523/R-B1/backups.
- After the audit and the rollback, a follow-up PR removes this folder so the cumulative release scope returns to its previous lane.

**Closed (#597).** Applied once in Production (M6 46292844583) and rolled back (M6 46487244274, ledger `rolled-back`, role absent;
#532). The plan files were removed from `main` so they no longer sit in the cumulative release scope of later plans; they remain at
commit `672762b6299d7422628a0df302811511326e68f6` (digest `1a4b05a63c6465a10822555d93ad6058e16ed75220a1692dceed7e09ff0ca099`).
`scripts/audit/tests/run-local.sh` reads them from that commit.
