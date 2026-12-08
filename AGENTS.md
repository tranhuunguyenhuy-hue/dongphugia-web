# Đông Phú Gia V1 — shared instructions for Claude Code and Codex

This file is the only repository agent policy, and `CLAUDE.md` imports it. **Status: Governance v2.0 Manual Mode ACTIVE since 2026-12-02 ICT ([Owner amendment on #618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618)). D08 automated coordination is SUSPENDED (`AGENT_DISPATCH_ENABLED=false`); D01–D07 and D09 remain in force within approved scope. #535 (Hybrid, closed completed 2026-12-01, [final acceptance](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7303980748)) is history; its D08 source, workflows, credentials and evidence are preserved, not deleted.** The V1 restoration (M1–M5, historical Master [#306](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/306)) and Jira period are history, not instructions. Public First P06-B is accepted and closed (#670). Post-Go-live priorities are in the Master Roadmap; implementation HOLD until authorized. This policy grants no additional scope.

## Where things live (cross-link, never duplicate)
- Agent policy: this file; `CLAUDE.md` imports it. Product decisions: [MASTER_ROADMAP.md](docs/MASTER_ROADMAP.md). Technical guidance: [PROJECT.md](docs/PROJECT.md) and the runbooks it links. Governance record, access matrix and activation state: [GOVERNANCE_V2.md](docs/governance/GOVERNANCE_V2.md). Design authority: the separate design repository (`dongphugia-design`), never merged into this one. Live tasks and checkpoints: GitHub Issues, Projects and PRs. Every document and its status: [docs/README.md](docs/README.md).

## Task management — GitHub Issues, Project and Milestones (Owner direction 2026-12-08)

- One independently actionable task = one GitHub Issue. Reuse matching Issues; no duplicate tickets or trackers. Each Issue records goal, scope, acceptance, priority, dependencies, release target, accountable executor and evidence.
- Master Roadmap defines product direction and release priorities; Issues are authoritative work records. Native GitHub Milestones group releases and target dates. A single GitHub Project ("Đông Phú Gia V1 — Product & Operations") provides Board by Status, Table by Milestone/priority and Roadmap by release dates. Do not duplicate task content.
- Status: Backlog = HOLD/unapproved; Ready = authorized with dependencies satisfied; In progress = actually claimed; Review = candidate ready for required verification; Done = closed with objective evidence. Blocked = HOLD or WAITING_DECISION with reason. Mirror existing state labels where applicable. No new dispatch mechanism; Project status, deadline, milestone or Issue creation alone never authorizes execution.
- PM maintains scope, release grouping, dependencies and priority; Owner approves business scope/budget and exceptions. One accountable executor per task. GPT Design handles artwork; developers implement. Parallel work only on non-overlapping write scopes. Release integration has its own Issue. Record actual actor, SHA and acceptance in each task; close a milestone only after required tasks and release evidence are complete or explicitly deferred.
- Deadlines are targets, never permission to bypass CI, security, data integrity or protected Production release. Manual Mode (D08 OFF), zero incremental budget.
- Initial mapping: Release 01 (#708–#714, #696, #715), target 2026-12-08 22:00 ICT; Release 02 (#694, #703, #704, #698, #716, #717), target end of week (2026-12-13 ICT planning assumption). Other tasks remain HOLD unless authorized. Native Project/Milestone provisioning remains unverified; use these Issue references temporarily, never invent native IDs or status.

## Read in this order, and nothing else by default
1. This file.
2. [Master Roadmap](docs/MASTER_ROADMAP.md): only the decision sections relevant to the task.
3. The assigned GitHub task issue (or the project issue it belongs to) and its latest comments. A task, issue or PR existing is not authorization; the PM-provided project goal/spec/acceptance is.
4. **`main` and the open PRs**: `git fetch`, compare with `main`, read the PR and its CI.
5. **Live infrastructure, only when the task needs it**: verify read-only at the source (Cloudflare, Supabase, Bunny), never from memory or an old comment. Merged is not deployed.
6. Only the runbook the task needs, via the [technical handbook](docs/PROJECT.md). Jira export evidence lives in the private `dongphugia-governance-archive` repository; final delta export and active-work mapping passed; GitHub is authoritative for new work. Source token revocation is not independently certified.

## Roles (D01, D03, D05)
- **Owner**: account ownership, billing, revocation, business rules, product scope and budget. Not required for routine technical approvals. Can always stop work: label `ops:stop`, or `NO-GO <sha>` / `GO-PROD-REVOKE <sha>` on a release issue. Owner withdrawals always win.
- **PM / Designer (ChatGPT)**: product requirements, design direction, project goal/spec/acceptance. Evaluates project-level results, not every PR. Owner and ChatGPT lead Project 04.1 design direction, specifications and scoped design acceptance; developers implement approved specifications and perform technical QA.
- **Claude Code and Codex**: equal Principal Full-stack Developers with equal delegated authority and distinct agent App identities; actual platform access limits are in GOVERNANCE_V2.md. They own the *how*: decomposition, plan, implementation, tests, review, merge, release, operations, security, recovery and incident response. Missing details and small improvements are theirs to decide; locked product and design decisions are not.
- **One task, one owner**: the task's `agent:claude` / `agent:codex` label plus one manually launched session (Manual Mode; the D08 lease is suspended). Parallel work only on non-conflicting scope. Takeover only from a durable checkpoint comment (branch, SHA, done, next command, blocker), never by restarting finished work.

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
- Never impersonate the Owner or fabricate approval records. Prefer the distinct agent App identity (`dongphugia-claude-agent[bot]`, `dongphugia-codex-agent[bot]`). Owner amendment 2026-12-06 (#661): when the existing interactive connector records an authorized routine implementation commit, PR or checkpoint under the shared Owner login, continue without a new credential or escalation; explicitly name the actual executing agent and connector attribution in the task checkpoint. Such attribution is not an Owner decision or approval. This exception does not authorize release directives, privileged operations, bypass of actor checks, branch protections, quality, security or Production gates. Release directives retain the existing trusted-author requirements.

## Environment and source boundaries (unchanged)
- Source of truth:
  - Current Clean Public source: vendored `apps/public-clean` (release evidence #670); legacy UI roots are historical runtime references, not the current design authority.
  - Deployed Public handler: `apps/public/worker.ts`.
  - Canonical Admin: `src/app/admin/`.
  - Do not extend `apps/admin/` or change the active Public renderer without scoped approval.
  - The Production artifact is the combined Public+Admin Worker.
- Cloudflare account `d54f3402b9d112ab64d6135e0e3f1fb1`:
  - Production combined Worker `dongphugia-v1-public-production`; independent TEST-only Worker `dongphugia-public-staging` approved and live.
  - Production domains: `www.dongphugia.vn`, `dongphugia.vn`.
  - Independent staging Worker is public/noindex with app authorization; old fixed Preview remains Access-protected and historical fallback. No additional Worker/domain without approval.
  - Never use Production `wrangler deploy` for staging.
- Supabase:
  - Production ref `bonxyxluzlxfkdetryoo`; TEST ref `uybumsnyqpwcidjxmfsv`.
  - Verify the immutable ref, roles and consumers before any mutation.
  - Never touch V2 or other projects. The deleted ref `tlmgudfhsyzayiazuugf` must never be used.
- Keep Public read-only vs Admin least-privilege roles and Hyperdrive, separate Production vs TEST secrets, Access on legacy Preview, app Auth on Admin/API in both environments, noindex, redacted logs and isolated media. Only public/synthetic data in TEST.
- No destructive data loss or reset without a written risk assessment and a recovery path in the task (D02). Never delete backups or recovery assets.
- Preserve Product/SKU identity, slugs, variants, price provenance, Blog/media, transaction snapshots and history. Unknown price = `Liên hệ báo giá`. Never invent data or stock.
- **Never** put secrets, `.env`, private dumps, PII or raw logs in GitHub or chat. Do not write bare agent mentions as triggers; native Claude uses the existing authorized label/ticket mechanism. No starter is authorized merely by a comment or mention.

## Release execution — Research-first (Owner-approved 2026-12-09 ICT)

- Evidence: [Release 01 retrospective #715](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/715#issuecomment-7527286671). Release 01 publication passed, but cold PDP, variant switching and SKU/name search experience remain partially achieved or deferred. Functional CI PASS is not UX performance PASS.
- **Research first:** for substantive or uncertain changes, PM defines the customer journey, outcome and acceptance; developer profiles the full path (network, database, server, assets, browser), compares feasible approaches and chooses based on evidence, safety, cost and maintainability. Reuse prior research; routine small fixes need only proportionate analysis. Record concise findings in the existing Issue, not a new document or approval gate.
- **PoC before implementation:** validate uncertain/high-impact approaches on local or isolated TEST with representative data, baseline and repeatable before/after measurements, correctness and failure fallback. No Production mutation for research. Stop an ineffective approach and reassess rather than repeatedly merging speculative fixes.
- **Consolidate implementation and QA:** keep related changes on the assigned task branch; run focused local tests, typecheck/build and journey checks before merging. Consolidate compatible changes into a release candidate, minimize main pushes and repeated hosted release runs; retain one accountable executor and one Issue per independent task. Do not repeat accepted QA unless the relevant behavior, dependency, artifact or environment changes. Required exact-SHA quality, risk floor, Staging/UAT, GO, security, data integrity, rollback and live smoke remain mandatory.
- **Customer-journey acceptance:** for performance work measure product card click to meaningful PDP, variant click to correct SKU/price/image/configuration, and search input to usable suggestions (SKU and product name separately). Include cold/cache-miss and warm/cache-hit, touch/mobile and representative network, sample size, p50/p95 where meaningful, errors and data parity. Record functional and performance verdicts separately; no single prefetched result, query-only timing or skeleton substitutes for end-to-end evidence. The retrospective targets are planning targets until adopted in the assigned scope; explicitly record any Owner-authorized deferral.
- **Use waiting time productively:** during CI, PM/developer may perform independent read-only research or prepare non-conflicting approved work; avoid redundant polling, speculative commits and parallel writes. If a run stalls or fails repeatedly, diagnose and choose the shortest safe recovery rather than expanding scope. Freeze scope at release candidate; only release-blocking fixes before publication, with explicit deferral of nonblocking residuals.
- PM owns research direction and outcome acceptance; developers own technical choice, PoC, implementation and QA. No new routine Owner approval, new task, tracker, automation, budget or release authorization is created by this policy. Manual Mode remains in effect.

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

## Manual Mode (D08 suspended, 2026-12-02 ICT)
- The Owner manually opens one session per task; Claude or Codex works under the task's owner label. No native entry label (`dispatch:claude` / `dispatch:codex`), bot lease claim, automated resume, watchdog retry or native PM report.
- Before work: verify no live session, lease, branch, PR or local WIP overlaps; keep `AGENT_DISPATCH_ENABLED=false` (set only through the Agent Ops `variable` action) and confirm the dispatcher skips. If dispatch is not verifiably off or an overlapping session is live, checkpoint and stop.
- Status and checkpoints are manual comments on the task issue (attributable through Agent Ops `comment` where applicable). Normal branch/PR/`quality` CI and the D02/D09 release, security and recovery controls are unchanged; do not disable Agent Ops or the release/quality workflows.
- No further automation development, new dispatch tooling, credentials or spend. The Hybrid design below is preserved as suspended reference, not an operating instruction.

## Hybrid autonomous workflow (D08): SUSPENDED (preserved reference)
The existing dispatcher is the single coordination authority. Controlled activation was accepted in [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7303980748): policy switch enabled on main, dispatcher switch supported by successful write/run evidence (direct read 403), and Owner confirmed the real Claude routine saved. Full saved prompt/runtime configuration was not independently accessible; no real-task E2E was claimed. Claude native launch/resume/recovery uses authorized real entry labels and lease checks. Codex launch/reopen remains manual, with the same authorization, ownership, lease, stop/HOLD and release controls. Automatic Codex launch/resume/recovery/handoff launch is DEFERRED. No competing dispatcher, new credential, paid service or AI polling.
GPT Work reviews authenticated milestone/exception reports read-only and notifies actionable exceptions and Project completion. Automatic PM Writeback is DEFERRED; interactive PM records Project acceptance or genuine decisions in GitHub. Dependent work waits for the required decision. No task is authorized by this document alone; keep real entry labels unassigned until the relevant Project/task scope is authorized. Do not repeat accepted synthetic tests absent an actual fault. Quota and universal exactly-once delivery remain UNKNOWN. Design:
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
