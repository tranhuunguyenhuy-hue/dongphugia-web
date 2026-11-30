# Governance Transition v2.0 — DRAFT (NOT ACTIVE)

**Status: DRAFT on branch `claude/nifty-hawking-j6k05g`. `AGENTS.md`, `CLAUDE.md`, `docs/MASTER_ROADMAP.md` and `docs/PROJECT.md` remain the binding authority until the controlled activation in [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535). Existing Production gates (#505, #511, #532) stay in force. This file does not replace any rule.**

## Decision register (Owner-approved in #535)
| ID | Decision | Effective |
|----|----------|-----------|
| D01 B | Claude Code and Codex are equal developers; task ownership; mutual takeover from a preserved checkpoint; parallel work only if non-conflicting | at activation |
| D02 D | After activation: full technical Production authority within approved product/budget scope; developers own risk, security, backup, validation, recovery, incident response. Owner keeps account ownership, revocation, business rules, scope, budget | at activation |
| D03 C | Developers own *how*; PM owns requirements/design direction; Owner owns business rules, budget, scope | at activation |
| D04 C | Self-test, self-review, self-accept, close and release against objective criteria; PM judges project-level results | at activation |
| D05 C | Project-driven: PM gives goal/spec/acceptance; developers decompose, plan, execute, update | at activation |
| D06 D | GitHub-only; Jira retired only after verified archive; no two-way sync; no deletion of Jira | after reconciliation |
| D07 C | Exception-only escalation (see matrix) | at activation |
| D08 | Event-driven autonomous workflow with six capabilities (below) | after E2E PASS |

## Escalation matrix (D07)
| Situation | Goes to |
|-----------|---------|
| Technical problem | developer resolves, no approval |
| Serious incident | notify PM + Owner, containment is not delayed |
| Product/design ambiguity | PM |
| Business rule, scope, budget, account-exclusive action | Owner |
| Unsafe or unrecoverable blocker | Owner, task set to HOLD |

## D08 — six capabilities, target design (all UNKNOWN until tested)
State lives only in GitHub: labels `state:READY|RUNNING|WAITING_DECISION|HOLD|DONE`, a checkpoint comment, one lease per task.
1. **Auto Dispatch** — workflow on `issues`/`labeled` by an allowed actor; deterministic YAML only, no model call.
2. **Resume** — workflow on a decision comment from an allowed actor; refuses stale, duplicate or replayed events (event id + head SHA + lease).
3. **Handoff** — durable checkpoint comment (branch, SHA, done, next command, blocker) before stop; the other agent resumes from it.
4. **Escalation** — label + mention per matrix; HOLD is explicit and never auto-started.
5. **Notification** — GitHub Mobile / authorized mention. ChatGPT receipt of issue events is **UNKNOWN**; fallback must be labelled as such.
6. **Recovery** — scheduled watchdog (YAML, no AI) expires leases past a runtime bound, bounded retries, kill switch label `ops:stop`; fails closed.

Open feasibility question: whether Claude Code and Codex can be started by a GitHub event on the existing subscriptions without paid API usage. **UNKNOWN**; must be proven or reported FAIL with the smallest alternative. No false PASS.

## Not done yet
Jira archive (blocked, see #535 comments), E2E tests, activation, `AGENTS.md`/`CLAUDE.md` rewrite, role-lane removal.
