---
name: Agent task
about: Project/task for Claude Code or Codex (GitHub-only; PM gives goal, spec and acceptance; the agent owns the how)
title: "[agent:claude|codex] Short task name"
labels: ["state:HOLD"]
---

## Goal (PM)
One or two sentences: approved product outcome, why now, source roadmap decision/parent Issue, priority and dependencies. HOLD until explicitly activated.

## Spec and acceptance (PM)
- Scope, allowed write paths, exclusions, release target and locked design/business decisions.
- Acceptance criteria, each checkable as PASS / FAIL / UNKNOWN.

## Owner (agent)
- Label exactly one of `agent:claude` / `agent:codex` and one `state:*` label. One task, one owner, one manually launched session; no conflicting writes.
- Branch: `claude/<issue>-<slug>` or `codex/<issue>-<slug>`.

## Plan, risks and rollback (agent)
- Decomposition and technical plan (agent owns the how).
- Data/auth risk. Worker rollback is not SQL rollback, and code rollback does not restore data.

## Escalation (exception-only)
Technical: resolve yourself. Serious incident: contain, then notify PM and Owner. Product/design ambiguity: PM. Business rule, scope, budget, account-exclusive action: Owner. Unsafe/unrecoverable: set `state:HOLD`.

## Checkpoint (agent, before stopping or handing over)
Actual agent, branch/SHA, done, PASS/FAIL/UNKNOWN with evidence links, next command, blocker. Follow checkpoint cadence in AGENTS.md; no duplicate reports.
