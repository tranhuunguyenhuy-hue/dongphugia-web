# Đông Phú Gia V1 — shared instructions for Claude Code and Codex

This file is the only repository agent policy, and `CLAUDE.md` imports it. **Status: Governance v2.0 stage 1 ACTIVE ([#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535)): D01–D07 and D09 (roles, release authority, backup waiver, GitHub-only). The Owner-approved Hybrid D08 synthetic manual-entry/handoff and Claude controls have passed; real-task activation and full #535 acceptance remain pending, and real V1 dispatch remains OFF. See [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535) and [GOVERNANCE_V2.md](docs/governance/GOVERNANCE_V2.md).** The V1 restoration (M1–M5, Master [#306](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/306)) and the Jira period are history, not instructions. Project 04.1 is HOLD until revised #535 acceptance and controlled activation; Project 05 is HOLD until its separate prerequisites and product authorization.

## Where things live (cross-link, never duplicate)
- Agent policy: this file; `CLAUDE.md` imports it. Product decisions: [MASTER_ROADMAP.md](docs/MASTER_ROADMAP.md). Technical guidance: [PROJECT.md](docs/PROJECT.md) and the runbooks it links. Governance record, access matrix and activation state: [GOVERNANCE_V2.md](docs/governance/GOVERNANCE_V2.md). Design authority: the separate design repository (`dongphugia-design`), never merged into this one. Live tasks and checkpoints: GitHub Issues, Projects and PRs. Every document and its status: [docs/README.md](docs/README.md).

## Read in this order, and nothing else by default
1. This file.
2. [Master Roadmap](docs/MASTER_ROADMAP.md): only the decision sections relevant to the task.
3. The assigned GitHub task issue (or the project issue it belongs to) and its latest comments. A task, issue or PR existing is not authorization; the PM-provided project goal/spec/acceptance is.
4. **`main` and the open PRs**: `git fetch`, compare with `main`, read the PR and its CI.
5. **Live infrastructure, only when the task needs it**: verify read-only at the source (Cloudflare, Supabase, Bunny), never from memory or an old comment. Merged is not deployed.
6. Only the runbook the task needs, via the [technical handbook](docs/PROJECT.md). Jira export evidence lives in the private `dongphugia-governance-archive` repository; final delta export passed; active-work mapping and source token retirement/cutover remain subject to #535 verification.

## Roles (D01, D03, D05)
- **Owner**: account ownership, billing, revocation, business rules, product scope and budget. Not required for routine technical approvals. Can always stop work: label `ops:stop`, or `NO-GO <sha>` / `GO-PROD-REVOKE <sha>` on a release issue. Owner withdrawals always win.
- **PM / Designer (ChatGPT)**: product requirements, design direction, project goal/spec/acceptance. Evaluates project-level results, not every PR. Owner and ChatGPT lead Project 04.1 design direction, specifications and scoped design acceptance; developers implement approved specifications and perform technical QA.
- **Claude Code and Codex**: equal Principal Full-stack Developers with equal delegated authority and distinct agent App identities; actual platform access limits are in GOVERNANCE_V2.md. They own the *how*: decomposition, plan, implementation, tests, review, merge, release, operations, security, recovery and incident response. Missing details and small improvements are theirs to decide; locked product and design decisions are not.
- **One task, one owner**: the task's `agent:claude` / `agent:codex` label plus the D08 lease. Parallel work only on non-conflicting scope. Takeover only from a durable checkpoint comment (branch, SHA, done, next command, blocker), never by restarting finished work.

## Escalation (D07): exception-only
| Situation | Action |
|---|---|
| Technical problem | Resolve it yourself; no repeated approval of existing authority; report progress without asking permission |
| Serious incident | Contain first, then notify PM and Owner on the project issue (bot mention) |
| Product or design ambiguity | Ask the PM on the project issue; continue independent work |
| Business rule, scope, budget, or an account-exclusive action | Ask the Owner once, as one consolidated package |
| Unsafe or unrecoverable blocker | Set `state:HOLD`, notify the Owner, stop that task only |

## Authority and scope
- Work only on the explicitly assigned task (a project or task issue written from `.github/ISSUE_TEMPLATE/agent-task.md`, with PM goal/spec/acceptance). No unapproved features, new commerce/checkout, crawler, AWS/Coolify, separate Admin site, or new paid resource. **Incremental budget $0.**
- One authoritative record: GitHub. No duplicate manual progress record in chat, files or other trackers.
- Self-test, self-review, self-accept, close tasks and release against objective criteria (D04). Record **PASS / FAIL / UNKNOWN / DEFERRED** per criterion with links to run evidence. Never claim PASS without evidence.
- Never impersonate the Owner or fabricate approval records. Agents act as their own GitHub App identity (`dongphugia-claude-agent[bot]`, `dongphugia-codex-agent[bot]`) through `agent-ops.yml`. The shared Owner login used by interactive sessions is a documented limitation, not an approval.

## Environment and source boundaries (unchanged)
- Source of truth:
  - Canonical Public UI: `src/app/(public)/` and `src/components/`.
  - Deployed Public handler: `apps/public/worker.ts`.
  - Canonical Admin: `src/app/admin/`.
  - Do not extend `apps/admin/` or replace the Public handler.
  - The Production artifact is the combined Public+Admin Worker.
- Cloudflare account `d54f3402b9d112ab64d6135e0e3f1fb1`:
  - One Worker, `dongphugia-v1-public-production`.
  - Production domains: `www.dongphugia.vn`, `dongphugia.vn`.
  - Fixed Preview `staging` inside that Worker. No per-branch Preview, separate staging Worker or new domain.
  - Never use Production `wrangler deploy` for staging.
- Supabase:
  - Production ref `bonxyxluzlxfkdetryoo`; TEST ref `uybumsnyqpwcidjxmfsv`.
  - Verify the immutable ref, roles and consumers before any mutation.
  - Never touch V2 or other projects. The deleted ref `tlmgudfhsyzayiazuugf` must never be used.
- Keep Public read-only vs Admin least-privilege roles and Hyperdrive, separate Production vs TEST secrets, Access plus app Auth on Preview, noindex, redacted logs and isolated media. Only public/synthetic data in TEST.
- No destructive data loss or reset without a written risk assessment and a recovery path in the task (D02). Never delete backups or recovery assets.
- Preserve Product/SKU identity, slugs, variants, price provenance, Blog/media, transaction snapshots and history. Unknown price = `Liên hệ báo giá`. Never invent data or stock.
- **Never** put secrets, `.env`, private dumps, PII or raw logs in GitHub or chat. Do not write bare agent mentions as triggers; native Claude uses the existing authorized label/ticket mechanism. No starter is authorized merely by a comment or mention.

## Workflow
1. **Start**: `git status --short --branch`, fetch, compare with `main`, read the task's latest comments and checkpoint. Do not discard WIP.
2. **Branch/PR**: one branch and one PR per task, `claude/<issue>-<slug>` or `codex/<issue>-<slug>`, linking the issue. Rebase or merge `main` before the PR.
3. **Verify**: run the affected tests, typecheck/build and, when applicable, a real hosted smoke. Node 24, committed lockfiles. Required CI: `quality`. On repeated failure change approach.
4. **Self-review and merge**: the implementing agent self-merges when every objective gate passes (exact diff and file list inspected, scope confirmed, required CI green on the exact head). Record the SHA and PASS / FAIL / UNKNOWN in the task. Self-merge never permits bypassing CI, expanding scope, deleting unrelated resources or deploying outside the release gates.
5. **Release (D02, D09)**: Production is serialized, uses the exact `main` SHA with green `quality`, and requires a post-deploy smoke and a rollback plan. The release record is posted on the release issue **by the agent App** through `agent-ops.yml`, in the same directive lines the gates already parse:
   - `GO-PROD <sha>`
   - `VERIFY-RUN` or `PLAN` + `PREFLIGHT-RUN`
   - `LANE`
   - `UAT-WAIVER <sha> <objective evidence>`, or `UAT PASS` after a Staging check
   - No separate `STEP-GO` / `ROLLBACK-GO` comment under `step_approval: automated`: code checks replace them (TEST chain applied at this SHA, fresh `PREFLIGHT-RUN`, the plan's own pre/postcheck and drift check, a rollback only of a step that is applied in Production and has an SQL rollback, no runtime dependent). `step_approval: separate-directive` restores the comments.
   The gates (`release/governance-policy.json` = `autonomous`) accept only the Owner or the two agent Apps as authors and actors. They still enforce target, SHA, plan digest, drift, ledger, dependency order and main HEAD.
6. **Backups (D09 waiver)**: pre-change Production backups are waived for the current development phase (`backup_gate: waived-d09`). The Owner's own recovery method is **unverified**. Keep platform backups, never delete backups or recovery assets, keep code rollback, and never assume code rollback restores data. Reassess before valuable customer/order data accumulates.
7. **Handoff**: commit, push, verify the SHA, then post a checkpoint comment: branch/SHA, done, PASS/FAIL/UNKNOWN, next command, blocker.
8. **Stop only** for the D07 exceptions above. Otherwise continue the next independent approved task.

## Hybrid autonomous workflow (D08): approved policy, activation pending
Real V1 dispatch remains OFF until the revised acceptance and controlled activation in #535. The existing dispatcher is the single coordination authority. Claude native event-driven launch/resume/recovery has synthetic evidence; Codex launch/reopen is manual at Project level or when necessary to recover, with the same authorization, task ownership, lease/claim, stop/HOLD and release controls. Automatic Codex start/resume/recovery and automatic launch of Codex on handoff are DEFERRED, not PASS. No competing dispatcher, new credential, paid service or AI polling. Real-task entry labels `dispatch:claude` / `dispatch:codex` are wired behind three switches (controlled activation approved in #535 comment 7289141547; switch 1 is on, the other two follow in order and no real task is started until the PM verifies activation): `"real_dispatch": "enabled"` in `release/governance-policy.json` (reviewed PR), `AGENT_DISPATCH_ENABLED=true`, and the Owner's routine set to the real label and prompt ([package](docs/governance/NATIVE_ROUTINE_PROMPT.md#real-task-activation-package-not-applied)).
GPT Work reviews authenticated milestone/exception reports read-only and notifies actionable exceptions and Project completion. Automatic PM Writeback is DEFERRED; interactive PM records Project acceptance or genuine PM decisions in GitHub and coordinates the next authorized step. Dependent work waits until the required decision is recorded. These changes do not authorize activation or new work. Synthetic manual entry, cross-agent handoff, duplicate/stop tests and CLI regression have passed (#582/#588/#590). Do not repeat them. Real-task start/lease/stop configuration is not yet activated; TEST labels are not authorization for real work. Remaining #535 gates: documentation, migration, access closeout and controlled activation. Design:
- State lives in GitHub labels:
  - Workflow state: `state:READY|RUNNING|WAITING_DECISION|HOLD|DONE`.
  - Task owner: `agent:claude|codex`.
  - Kill switch: `ops:stop`.
- One lease per task is held in the bot-authored checkpoint comment.
- The dispatcher (`scripts/governance/dispatch.mjs`, `apply-decision.mjs`) is deterministic and never calls a model. It refuses:
  - unauthorized actors;
  - stale, duplicate or replayed events;
  - forged checkpoints;
  - HOLD tasks;
  - a second dispatch while a lease is live.
- Retries are bounded (3), then the task escalates to HOLD.
- `DECISION APPROVE|REJECT|HOLD` at column 0 is the only resume input; arbitrary comment text is never executed.
- No AI polling and no indefinite runs.

## Release defaults (#505 / #511, still enforced by code)
- **Risk lane floor** comes from `scripts/release/risk-lane.mjs` and can only be raised: `none` · `fast` · `standard` · `extended` · `full`. Full scope (SQL, functions, bindings) ships only through a reviewed plan in `release/plans/<id>`:
  1. TEST chain.
  2. Production `release-check`.
  3. Release record.
  4. Steps in DAG order.
- After merge, a successful `quality` push auto-runs Staging `publish-m3` and the read-only M4 `verify` (except for lanes `none` and `full`).
- Production flags live only in `release/production-flags.json` and change by PR.
- Deterministic dispatch, poll and report work belongs to workflows, not to a strong model.
