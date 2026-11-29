# D09 — access matrix and simplified gate inventory (DRAFT, NOT ACTIVE, no secrets)

Verified from the Claude Code cloud session on 2026-11-29. Existing gates (#505/#511/#532) stay binding until a validated activation.

## Actual access (Claude Code session)
| Surface | Access today | Identity | Gap |
|---|---|---|---|
| GitHub `dongphugia-web` (public) | MCP read/write, Actions dispatch, push to `claude/*` | **Owner account** (`get_me`), not an agent identity | No distinct attributable identity; D02 limitation to document |
| GitHub `dongphugia-design`, `dongphugia-governance-archive` | **None**: `add_repo` denied by the session classifier; archive repo does not exist | n/a | Owner attaches/creates (package item 1) |
| Cloudflare | MCP connected (`whoami` = Owner user id) | Owner user | Scope/permissions of the token UNKNOWN; no per-agent token |
| Supabase Production / Staging | MCP SQL + advisors + migrations list on both | Platform connector (Owner) | Prod write via MCP is not gated by plan/ledger; separate TEST/PROD least-privilege roles not yet per agent |
| Bunny | none seen | n/a | UNKNOWN, only if used |
| Jira | MCP read/write (needed until final delta) | Owner | retire after reconciliation |
| Codex | not observable from this session | n/a | UNKNOWN: needs its own test run |

## Gate inventory → proposed replacement at activation (proposal only)
| Today | Replacement (automated, still fail-closed) |
|---|---|
| `GO-PROD` / `STEP-GO` / `ROLLBACK-GO` / `UAT PASS` comments | Workflow checks target ref, SHA = tested `main` head, actor in allow-list, plan digest, tests green, then runs; audit trail = run log + task record |
| Fresh backup < 2 h | Waived by D09 for current phase; platform backups kept; Owner recovery method UNVERIFIED; reassess before customer/order data |
| Manual SQL / manual dispatch | Event-driven dispatch from task state (D08) |
| Environment review by shared Owner account | Not independent identity today; remove only with attributable agent credentials |
Kept: target/ref guards, drift checks, bounded runtime, redacted logs, kill switch, post-change verification.
