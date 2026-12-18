# Đông Phú Gia V1 — shared instructions for Claude Code and Codex

This file is the sole live repository agent policy; `CLAUDE.md` imports it. **Lean AI Delivery v1.0 (LAD-D01–D09), Manual Mode, approved 18 Dec 2026 ICT; effective only on merge of this transition PR.** The prior baseline (Governance v2.0 Manual Mode ACTIVE since 2026-12-02 ICT; D08 automated coordination is SUSPENDED; D01–D07 and D09 remain in force within their approved, non-superseded scope) is preserved under [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618) and [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535). LAD-D08 is measurement, not automation. `AGENT_DISPATCH_ENABLED=false`; no new credentials, schedule, task, release or spend authority. V1 restoration (M1–M5, [#306](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/306)) and Jira are historical; Public First accepted (#670). Product, design, data, security, release and recovery constraints remain in force unless explicitly superseded.

## Lean AI Delivery — operating rules
- **Purpose:** every package links to an approved outcome (qualified traffic, orders/enquiries, reliability or required foundation). No orphan improvements. Existing Roadmap, Issues, PRs and private Project are the only work records.
- **PM context recovery:** before planning, handoff, acceptance or release, read this policy, relevant roadmap decisions, latest Issue/checkpoint, main/PR/CI and relevant live evidence. Report exact SHA, actual state, next action and unresolved decisions; UNKNOWN stays UNKNOWN. Chat history alone is not authority. Record each decision once, not in a duplicate diary.
- **Packages:** PM defines priority, dependencies, scope, risk, acceptance and allowed writes. Owner manually launches each agent; one accountable owner per Issue, both agents can work on independent scope without overlapping writes. Continue only approved packages. Reuse durable checkpoints and valid QA when switching agents; no unnecessary restarts.
- **Acceptance:** AI self-accepts routine low-risk objective criteria with evidence. PM independently verifies high-risk data/auth/commerce/SEO/release and unresolved product acceptance; independent additional reviewer when required, not automatic double QA. Owner decides business/design acceptance where required and explicitly authorizes Production for exact SHA. Keep mandatory checks and risk floor. Reuse QA only if relevant inputs, paths and environment still match.
- **Daily release:** consolidate safe accepted changes into one daily candidate where practical; no numerical quota or forced release. Separate blocked or risky changes. PM presents scope, exact SHA, gates, recovery and outstanding risks in one decision. Explicit Owner GO-PROD mandatory, Production serialized, existing technical gates unchanged; no automatic schedule.
- **Production monitoring:** use existing free Cloudflare, Supabase and GSC; GA4 HOLD until permission and separate authorization. Verify critical Commerce/read paths and health after release without load or real transactions unless approved. On incident contain, preserve evidence, notify PM/Owner; use only authorized verified compatible recovery. Destructive restore or SQL reversal needs its own authority and safeguards. Code rollback is not data recovery.
- **Daily PM:** on Owner request and material checkpoints reconcile Issues/Project, report completed/active/blocked, outcome, next batch and consolidated decisions. Suggested manual morning/midday/end-of-day reviews; no schedule created. Keep Checkpoint Protocol below. Five-working-day pilot starts with first new authorized package; measure task duration, CI/wait, Owner handoffs, rework, token usage if available (otherwise UNKNOWN), delivery rate and change failures. Compare like-for-like with R03/R04 baseline; no new dashboard or fabricated KPI.
- **Reuse:** adopt LAD core in future projects only with explicit approval; project-specific profile contains architecture, budget, authority and release safeguards.

## Where things live (cross-link, never duplicate)
- Agent policy: this file; `CLAUDE.md` imports it. Product decisions: [MASTER_ROADMAP.md](docs/MASTER_ROADMAP.md). Technical guidance: [PROJECT.md](docs/PROJECT.md) and the runbooks it links. Governance record, access matrix and activation state: [GOVERNANCE_V2.md](docs/governance/GOVERNANCE_V2.md). Design authority: the separate design repository (`dongphugia-design`), never merged into this one. Live tasks and checkpoints: GitHub Issues, Projects and PRs. Every document and its status: [docs/README.md](docs/README.md).

## Task management — GitHub Issues, Project and Milestones (Owner directions 2026-12-08 and 2026-12-16)

- One independently actionable task = one GitHub Issue. Reuse matching Issues; no duplicate tickets or trackers. Each Issue records goal, scope, acceptance, priority, dependencies, release target, accountable executor and evidence.
- [Roadmap 2027 v1.5 — Lean Growth](docs/MASTER_ROADMAP.md) defines Owner-approved product direction and rolling priorities; Issues are authoritative work records. One verified private GitHub Project ([Đông Phú Gia — Roadmap 2027](https://github.com/users/tranhuunguyenhuy-hue/projects/1)) with three views: Roadmap (horizon), Execution Board (status with Agent filtering), Backlog (priority/workstream). Five primary fields: Workstream, Status, Priority, Horizon (NOW/NEXT/LATER), Agent. Milestones and target dates only for actual approved release groupings. No duplicate task content, separate agent boards or invented native IDs; Project provisioning was verified on 2026-12-16 ICT. Milestone provisioning is not independently verified.
- Status: Backlog = HOLD/unapproved; Ready = authorized with dependencies satisfied; In progress = actually claimed; Review = candidate ready for required verification; Done = closed with objective evidence. Blocked = HOLD or WAITING_DECISION with reason. Mirror existing state labels where applicable. No new dispatch mechanism; Project status, deadline, milestone or Issue creation alone never authorizes execution.
- PM maintains scope, release grouping, dependencies and priority; Owner approves business scope/budget and exceptions. One accountable executor per task. GPT Design handles artwork; developers implement. Use both agents for independent approved packages when capacity and safe dependencies permit; no overlapping write scopes. Release integration has its own Issue. Record actual actor, SHA and acceptance in each task; close a milestone only after required tasks and release evidence are complete or explicitly deferred.
- Deadlines are targets, never permission to bypass CI, security, data integrity or protected Production release. Manual Mode (D08 OFF), zero incremental budget.

- Roadmap 2027 v1.5: D12–D35 amend planning only. Keep product scope and release-specific HOLD until separately approved; R03/R04 released 18 Dec (see #695 and #698); #716 is follow-up monitoring only, GA4 and R05 HOLD. Do not revive retired tasks or treat #763 as activation. Professional scope remains research pending a decision. Preserve C+ below.

### C+ Native First — Roadmap 2027 synchronization (Owner approved 2026-12-16 ICT)

- GitHub Issues and their evidence-bearing comments are the single authoritative task records. The private Project is a derived planning/visualization surface, not a second tracker or authorization source. PM maintains the existing five fields, distinct from execution authority; Priority, Horizon, Workstream and Agent are not automatically synchronized.
- Verified native Project workflows: (1) Auto-add to project ON for `dongphugia-web` only, filter `is:issue is:open label:"state:HOLD"`; (2) Auto-add sub-issues ON for existing Project parent items; (3) Item added ON for Issues only, sets Status to Backlog; (4) Item closed ON, sets Project Status to Done. Auto-close issue OFF and Sync with issue status OFF: no reverse Project-to-Issue writes or status sync. This configuration authorized no new workflow code, token, permission, task, or incremental spend; no synthetic test Issue was created.
- New HOLD Issues enter Backlog, not Ready. An authorized Issue that starts outside the intake filter may be linked by PM when necessary; existing items remain linked as their state changes. Sub-issues belong only to already authorized scope. Never create a task or change its actual state just to populate the Project. No automatic agent launch, dispatch label, or release.
- Claude and Codex update their existing assigned Issue, state/agent labels, checkpoint and evidence under Manual Mode. PM reconciles Project Status against authoritative labels and evidence: HOLD → Backlog (Blocked for a documented blocker); READY → Ready only after explicit activation and satisfied dependencies; RUNNING → In Progress; WAITING_DECISION → Blocked with reason; Review only on candidate handoff; DONE/closed → Done only for completed scope with objective acceptance evidence. Native closure automation is a display update, not proof of completion; closures as not planned/duplicate, reopened items or contradictory labels require PM reconciliation. Project card moves, labels displayed on cards, and planning horizons never activate work or grant GO-PROD.
- Use existing GitHub connector permissions for routine Issue/PR records. Direct Project API access is unverified; UI edits use an existing authenticated session if available. Do not mint/share credentials, copy private Project metadata into public logs, broaden permissions, or build GitHub Actions/MCP bridges merely to fill Project fields. Stop at an actual access gap and report it to PM. Preserve approved product decisions, old Governance D08 OFF, release-specific HOLD, existing release protections and zero incremental budget. Any new automation or permission requires separate Owner authorization.

## Read in this order, and nothing else by default
1. This file.
2. [Master Roadmap](docs/MASTER_ROADMAP.md): only the decision sections relevant to the task.
3. The assigned GitHub task issue (or the project issue it belongs to) and its latest comments. A task, issue or PR existing is not authorization; the PM-provided project goal/spec/acceptance is.
4. **`main` and the open PRs**: `git fetch`, compare with `main`, read the PR and its CI.
5. **Live infrastructure, only when the task needs it**: verify read-only at the source (Cloudflare, Supabase, Bunny), never from memory or an old comment. Merged is not deployed.
6. Only the runbook the task needs, via the [technical handbook](docs/PROJECT.md). Jira export evidence lives in the private `dongphugia-governance-archive` repository; final delta export and active-work mapping passed; GitHub is authoritative for new work. Source token revocation is not independently certified.

## Roles (D01, D03, D05)
- **Owner**: account ownership, billing, revocation, business rules, product scope and budget. Not required for routine technical approvals. Can always stop work: label `ops:stop`, or `NO-GO <sha>` / `GO-PROD-REVOKE <sha>` on a release issue. Owner withdrawals always win.
- **PM / Designer (ChatGPT)**: product requirements, design direction, project goal/spec/acceptance. Evaluates project outcomes and required independent risk-based acceptance, not every routine PR. Owner and ChatGPT lead Project 04.1 design direction, specifications and scoped design acceptance; developers implement approved specifications and perform technical QA.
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
- Self-test, self-review and self-accept routine low-risk tasks against objective criteria; PM/required independent review and explicit Owner Production authorization apply as above. Close only accepted scope. Record **PASS / FAIL / UNKNOWN / DEFERRED** per criterion with links to run evidence. Never claim PASS without evidence.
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

## Workflow
1. **Start**: `git status --short --branch`, fetch, compare with `main`, read the task's latest comments and checkpoint. Do not discard WIP.
2. **Branch/PR**: one branch and one PR per task, `claude/<issue>-<slug>` or `codex/<issue>-<slug>`, linking the issue. Rebase or merge `main` before the PR.
3. **Verify**: run the affected tests, typecheck/build and, when applicable, a real hosted smoke. Node 24, committed lockfiles. Required CI: `quality`. On repeated failure change approach.
4. **Self-review and merge**: for routine low-risk changes, the implementing agent self-merges when every objective gate passes (exact diff and file list inspected, scope confirmed, required CI green on the exact head). High-risk changes additionally require the applicable independent acceptance. Record the SHA and PASS / FAIL / UNKNOWN in the task. Self-merge never permits bypassing CI, expanding scope, deleting unrelated resources or deploying outside the release gates.
5. **Release (D02, D09)**: Production is serialized, uses the exact `main` SHA with green `quality`, an explicit Owner GO-PROD for that SHA, and requires a post-deploy smoke and a rollback plan. Agent App technical permission does not grant business approval. The release record is posted on the release issue **by the agent App** through `agent-ops.yml`, in the same directive lines the gates already parse:
   - `GO-PROD <sha>`
   - `VERIFY-RUN` or `PLAN` + `PREFLIGHT-RUN`
   - `LANE`
   - `UAT-WAIVER <sha> <objective evidence>`, or `UAT PASS` after a Staging check
   - No separate `STEP-GO` / `ROLLBACK-GO` comment under `step_approval: automated`: code checks replace them (TEST chain applied at this SHA, fresh `PREFLIGHT-RUN`, the plan's own pre/postcheck and drift check, a rollback only of a step that is applied in Production and has an SQL rollback, no runtime dependent). `step_approval: separate-directive` restores the comments.
   The gates (`release/governance-policy.json` = `autonomous`) accept only the Owner or the two agent Apps as authors and actors. They still enforce target, SHA, plan digest, drift, ledger, dependency order and main HEAD.
6. **Backups (D09 waiver)**: the legacy configuration retains `backup_gate: waived-d09`; it is not permission to omit an approved release-specific backup. R03/R04 required and passed fresh backup/restore rehearsal (#695); monthly Catalogue backup remains HOLD. Require verified recovery for high-risk changes; any change to the legacy machine gate needs separate reviewed authorization. The Owner's own recovery method is **unverified**. Keep platform backups, never delete backups or recovery assets, keep code rollback, and never assume code rollback restores data. Reassess before valuable customer/order data accumulates.
7. **Handoff**: commit, push, verify the SHA, then post a checkpoint comment: branch/SHA, done, PASS/FAIL/UNKNOWN, next command, blocker.
8. **Stop only** for the D07 exceptions above. Otherwise continue the next independent approved task.

## Manual Mode (D08 suspended, 2026-12-02 ICT)
- The Owner manually opens one session per task; Claude or Codex works under the task's owner label. No native entry label (`dispatch:claude` / `dispatch:codex`), bot lease claim, automated resume, watchdog retry or native PM report.
- Before work: verify no live session, lease, branch, PR or local WIP overlaps; keep `AGENT_DISPATCH_ENABLED=false` (set only through the Agent Ops `variable` action) and confirm the dispatcher skips. If dispatch is not verifiably off or an overlapping session is live, checkpoint and stop.
- Status and checkpoints are manual comments on the task issue (attributable through Agent Ops `comment` where applicable). Normal branch/PR/`quality` CI and the D02/D09 release, security and recovery controls are unchanged; do not disable Agent Ops or the release/quality workflows.
- No further automation development, new dispatch tooling, credentials or spend. The Hybrid design below is preserved as suspended reference, not an operating instruction.

## Checkpoint Protocol v1.0 (Owner-approved 2026-12-17 ICT)
Applies to Codex and Claude in Manual Mode, including R03/R04. Update the assigned Issue when a meaningful work item completes, when a material change is committed, immediately on a blocker, and at most every 60 minutes during extended active work. At session end consolidate evidence on the existing PR. Record actual agent, branch/SHA, completed scope, PASS/FAIL/UNKNOWN with evidence links, next action and blocker. Reuse existing Issue/PR records; no trivial-operation reports, new tracker, polling, automated dispatch or new spend. This is a reporting rule, not task activation, merge or Production authorization. Existing release-specific Owner/PM gates prevail.

## Hybrid autonomous workflow (D08): SUSPENDED (preserved reference)
The old Hybrid design, dispatcher and all prior decisions are historical, not instructions. See [pre-transition policy](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/blob/b1fc0be78679a99a7c403fe8ddc5d9860e0d6ac8/AGENTS.md#hybrid-autonomous-workflow-d08-suspended-preserved-reference) and the [governance record](docs/governance/GOVERNANCE_V2.md). LAD-D08 measures performance and never reactivates old D08. Recent dispatcher skips do not authorize any configuration changes.

## Release defaults (#505 / #511, still enforced by code)
- **Risk lane floor** comes from `scripts/release/risk-lane.mjs` and can only be raised: `none` · `fast` · `standard` · `extended` · `full`. Full scope (SQL, functions, bindings) ships only through a reviewed plan in `release/plans/<id>`:
  1. TEST chain.
  2. Production `release-check`.
  3. Release record.
  4. Steps in DAG order.
- After merge, a successful `quality` push auto-runs Staging `publish-m3` and the read-only M4 `verify` (except for lanes `none` and `full`).
- Production flags live only in `release/production-flags.json` and change by PR.
- Deterministic dispatch, poll and report work belongs to workflows, not to a strong model.
