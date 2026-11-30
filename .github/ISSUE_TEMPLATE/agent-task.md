---
name: Agent task
about: Project/task for Claude Code or Codex (GitHub-only; PM gives goal, spec and acceptance; the agent owns the how)
title: "[agent:claude|codex] Short task name"
labels: ["state:READY"]
---

## Goal (PM)
One or two sentences: what outcome is wanted and why.

## Spec and acceptance (PM)
- Requirements and locked design/business decisions that must not change.
- Acceptance criteria, each checkable as PASS / FAIL / UNKNOWN.

## Owner (agent)
- Label exactly one of `agent:claude` / `agent:codex` and one `state:*` label. One task, one owner, one lease.
- Branch: `claude/<issue>-<slug>` or `codex/<issue>-<slug>`.

## Plan, risks and rollback (agent)
- Decomposition and technical plan (agent owns the how).
- Data/auth risk. Worker rollback is not SQL rollback, and code rollback does not restore data.

## Escalation (exception-only)
Technical: resolve yourself. Serious incident: contain, then notify PM and Owner. Product/design ambiguity: PM. Business rule, scope, budget, account-exclusive action: Owner. Unsafe/unrecoverable: set `state:HOLD`.

## Checkpoint (agent, before stopping or handing over)
Branch/SHA, done, PASS/FAIL/UNKNOWN, next command, blocker.
