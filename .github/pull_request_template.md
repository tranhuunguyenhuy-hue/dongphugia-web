## Issue and owner

- Issue: #
- Owner agent (`agent:claude` | `agent:codex`):
- Risk lane floor (computed on the PR; may only be raised):
- Files I declared in the issue as touched:
- Approved product outcome and what changed (no unrelated features):

## Evidence

- Source SHA and changed paths:
- Focused tests + relevant build/typecheck; inherited evidence and why still valid:
- Functional results on localhost (screenshots for UI):
- Preview `staging` URL/deployment ID OR Production URL/Worker version, when applicable:
- Hosted PostgreSQL / read-path / CRUD evidence **if applicable**:
- PASS / FAIL / UNKNOWN (each acceptance criterion in the issue):
- Required independent review (high-risk), or routine self-review evidence:
- Data/auth risk and rollback (Worker rollback ≠ SQL rollback; code rollback does not restore data):

## Scope and release

- [ ] Diff matches only the assigned task; no unapproved feature or infrastructure cleanup
- [ ] Verified correct Production vs TEST target; no credentials, PII or raw logs committed
- [ ] No unplanned destructive DB operation (risk assessment and recovery path in the task), no new cost, no CI bypass
- [ ] Merged ≠ deployed: a Production release uses the exact `main` SHA, the documented lane, explicit Owner GO-PROD for that SHA, and a release record accepted by the gates (`release/governance-policy.json`)
- [ ] Exact diff and file list self-reviewed; required CI PASS on the exact head (SHA recorded)
- [ ] Staging check against the acceptance criteria for runtime/UI changes (UAT PASS, or UAT-WAIVER with an objective reason)

**PR/CI success alone does not equal runtime acceptance.** See `AGENTS.md`.
