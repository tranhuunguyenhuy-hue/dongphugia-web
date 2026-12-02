# Governance v2.0: decision register, access matrix and activation state

Source: Owner-approved [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535) (D01–D09). The live agent policy is [AGENTS.md](../../AGENTS.md); this file is the register and the evidence record. No secrets here.

## Current activation state (2026-12-02 ICT; latest evidence overrides historical records below)
| Part | State | Evidence |
|---|---|---|
| D01–D07 and D09 | ACTIVE within delegated scope | #541, #551; no routine Owner technical approvals |
| Production authority and cleanup | PASS in observed scope | #589, [rollback run 46487244274](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46487244274), [postcheck](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/532#issuecomment-7288306993): temporary role removed; other roles untouched |
| D09 backup waiver | ACTIVE during development only | Owner recovery method unverified; preserve backups and reassess before valuable data |
| D06 Jira | Archive, final delta and mapping PASS; GitHub authoritative | [reconciliation](https://github.com/tranhuunguyenhuy-hue/dongphugia-governance-archive/blob/main/jira/DPG/RECONCILIATION.md), run 46477276587, archive 623731e4; source token revocation not independently certified |
| D08 | **SUSPENDED — Manual Mode** (Owner amendment, [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618), 2026-12-02 ICT) | `AGENT_DISPATCH_ENABLED=false` set by Agent Ops [run 46730549139](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46730549139) (`http=204`); one manually opened session per task; Claude native routine pause is an Owner-only action. Earlier Hybrid acceptance: [Claude controls](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7287302639), [Codex E2E](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7287954547), [CLI closeout](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7288352392) |
| PM | read-only review/notification PASS in observed scope | #557/#558/#578/#579; automatic writeback DEFERRED |
| Project CA | ACTIVE (manual, Claude accountable) | [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618), decision register CA-D01–D09 |
| Project 03 / 04.1 / 05 / 06 | HOLD | individual explicit restart only after CA M1 acceptance and their own prerequisites |

**Manual Mode (2026-12-02 ICT) supersedes the Hybrid operating state; D08 source, workflows, credentials and evidence are preserved.** Historical: **Governance v2.0 Hybrid accepted and #535 closed completed.** [Final acceptance](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7303980748) records switch 1 enabled, switch 2 successful write/dispatcher evidence (direct read 403), and switch 3 Owner confirmation at 14:21 ICT. Full saved prompt/runtime configuration was not independently accessible; no new real-task E2E was claimed. Codex automatic launch/resume/recovery/handoff launch and PM automatic writeback are DEFERRED; quota and universal exactly-once UNKNOWN. No project restart is authorized by this document. Interactive PM records decisions; GPT Work remains read-only. No new spend.

## Decisions
| ID | Decision |
|---|---|
| D01 | Claude Code and Codex are equal developers; one task, one owner; mutual takeover from a durable checkpoint |
| D02 | Full technical Production authority within approved scope; developers own risk, security, validation, recovery; the Owner keeps account ownership, billing, revocation, business rules, scope and budget |
| D03 | Developers own the how; PM owns requirements and design direction; Owner owns business rules, budget, scope |
| D04 | Self-test, self-review, self-accept, close and release against objective criteria; PM judges project-level results |
| D05 | Project-driven: PM gives goal, spec and acceptance; developers plan and execute |
| D06 | GitHub-only; Jira retired only after a verified archive and a final delta; no two-way sync; no deletion of Jira |
| D07 | Exception-only escalation (matrix below) |
| D08 | Hybrid: Claude native, Codex manual launch/reopen, shared ownership/lease/stop controls; read-only event-driven PM; deferred capabilities above; no AI polling or new spend |
| D09 | Autonomous infrastructure access for both agents, upfront and project-scoped; manual GO/UAT/PR approvals removed after the replacement is validated; pre-change backup waiver for the development phase |

Escalation: technical → resolve; serious incident → contain, then notify PM and Owner; product/design ambiguity → PM; business rule, scope, budget, account-exclusive action → Owner; unsafe or unrecoverable → `state:HOLD` and Owner.

## Access matrix (probes [46389654903](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46389654903), [46396168860](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46396168860), identity [46387436298](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46387436298); Claude and Codex are identical)
| Platform | Read | Write | Notes |
|---|---|---|---|
| GitHub (own App per agent: `dongphugia-claude-agent`, `dongphugia-codex-agent`) | PASS | PASS | exactly 3 repos; WARN: `administration=write`, install "All repositories" |
| Supabase TEST | PASS | PASS (temporary table) | Production is read-only in probes |
| Supabase Production | PASS | not probed | Reconciled: the Owner provisioned the agent tokens for the two approved projects; the platform issues Supabase personal access tokens at account level, not per project. The agent PATs currently see exactly 2 projects (Production and TEST; probe 46396168860 `project_count 2`), so their effective reach is those two; any project later added to the account would become reachable. Expiry `unspecified`. Write probe TEST only |
| Cloudflare Workers, Hyperdrive, Access, DNS | PASS | PASS (throwaway Worker) | Billing Read kept by the Owner |
| Cloudflare R2 | 403 | n/a | not used by the repository |
| Bunny | n/a (no agent credential) | n/a | **In live use**: the Production Worker binds `BUNNY_CDN_HOSTNAME=dpg-products.b-cdn.net`, `BUNNY_STORAGE_ZONE_NAME=dpg-products`, secret `ADMIN_PRODUCTION_MEDIA_KEY` (Admin uploads); live homepage media served from `dpg-products.b-cdn.net` (HTTP 200, read-only check 2026-12-01). Staging has `M3_PREVIEW_BUNNY_STORAGE_API_KEY`. No routine agent operation needs the Bunny API today, so no agent credential is requested; a CDN purge or storage admin task would be an access gap to raise then |
| Production SQL | n/a | via the M6 lane | `M6_OPERATOR_DATABASE_URL` (environment `production-sql-apply`) is consumed by every M6 operation, not only the audit cleanup: **kept**. The planned least-privilege `dpg_agent_operator` login does not exist yet (read-only check 2026-12-01), so the operator login stays the broad one; residual risk recorded in CREDENTIAL_REVIEW.md. P0 cleanup PASS (#532, run 46487244274) |

Environments carry no required reviewers (inventory run [46388712041](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46388712041)); the gates in code are the control. Agent identities are separate GitHub Apps, but interactive agent sessions may still act through the Owner login, which is not independent identity.

## Gate inventory
| Gate | State |
|---|---|
| Release author and actor | Owner, plus both agent Apps when `autonomous`; Owner `NO-GO`/`GO-PROD-REVOKE`/`UAT FAIL` always win |
| Pre-change Production backup proof | waived while `waived-d09` |
| Target, SHA, `quality`, plan digest, drift, ledger, dependency order, `main` HEAD, concurrency | unchanged, enforced in code |
| Separate `STEP-GO` / `ROLLBACK-GO` comments | replaced by code checks under `step_approval: automated` (TEST chain at this SHA, fresh preflight, plan pre/postcheck and drift, rollback only of an applied step with an SQL rollback, no runtime dependent); an interactive session's permission control had refused an agent that posted such a comment itself, which is why the requirement moved into code |
| Manual dispatch / manual SQL | agent Apps dispatch through `agent-ops.yml` |
| Fixed Staging lane (`v1-fixed-preview.yml`: `prepare-m3`, `publish-m3`, `lock-uat`) | **Owner-only removed for the combined Worker (2026-12-02, [#618](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/618))**: the identity gate of `prepare-m3`, the actor check of `publish-m3-fixed-preview.mjs` and the Agent Ops allow-list now follow `release/governance-policy.json` (Owner always; both agent Apps only while `autonomous`). Agent Ops accepts only those three operations, requires `operation` and an exact 40-hex `approved_source_sha`, and validates `uat_issue`, `plan_id`, `plan_digest`. Unchanged: main only, this repository, exact SHA = main HEAD, green `quality`, UAT lock, plan TEST chain, named Preview only (never Production), `cloudflare-staging` credentials only. Still Owner-only: the legacy M2 snapshot jobs (they read Production through `catalogue-direct-migration`), the HITA crawler, and Production environment reviewers. No new credential, budget or Production scope; D08 stays suspended. |

## Historical D08 evidence — original state-machine tests (not current operating instructions)
The following dated test observations predate the Owner-approved Hybrid amendment and later E2E. They are retained as evidence only; the current status and AGENTS.md above prevail. No historical credential, trigger or release instruction is authorized by these records.

### D08 capabilities: end-to-end evidence (2026-11-30, synthetic issues #553 and #554, real GitHub events, dispatcher switched on only for the test)
| Capability | Result | Evidence |
|---|---|---|
| Auto Dispatch: decision and state change | **PASS** | `state:READY` → dispatch comment, `state:RUNNING`, durable checkpoint with lease and attempt count; Codex-owned (#553) and Claude-owned (#554) tasks dispatched independently |
| Auto Dispatch: the agent actually starts | **FAIL / UNKNOWN** | no agent reacted to the dispatch comments written by the agent App (no connector reply, no reaction). At that point the dispatch-comment starter was unproven. Later native Claude labels succeeded; Codex comment-start failed and is DEFERRED under Hybrid. |
| Resume | **PASS** (state machine) | #554: `WAITING_DECISION` → an arbitrary instruction is ignored → `DECISION APPROVE` → `resume_approve` dispatch, `state:RUNNING` |
| Handoff / takeover | **PASS** | #553: owner label changed to the other agent while the lease was live → refused (`lease_held`); after expiry the watchdog dispatched the other agent (`lease_expired_retry`, attempt 2) |
| Escalation | **PASS** | #553: after 3 attempts → `state:HOLD` and an Owner mention (`retries_exhausted`); a further watchdog run on the HOLD task only logs `hold` |
| Notification | **PARTIAL** | the Owner is mentioned by an App comment; delivery to the Owner's device was not independently verified; there is no event channel to ChatGPT (fallback: mentions and GitHub Mobile) |
| Recovery | **PASS** | lease expiry, bounded retries (3), HOLD, no infinite retry |

Negative tests observed with real events: duplicate/replayed event (rerun of the READY run → `duplicate_event`, nothing written); live lease not taken over (`lease_held`); `state:HOLD` + `state:READY` never starts (`hold`, `ambiguous_state`); `ops:stop` (`kill_switch`); arbitrary comment text while waiting ignored (`no_decision_line`); the dispatcher's own label and comment events do not loop (`unhandled_event`, `not_waiting`, `handoff_recorded`); with `AGENT_DISPATCH_ENABLED` false the run is skipped. Covered by unit tests only: actor outside the allow-list, stale and future-dated events, forged or corrupt checkpoints, two owners, manual watchdog on a non-synthetic issue.

Cost and safety: every decision is deterministic code with no model call; each run took seconds of free Actions time; the schedule is hourly and only expires leases; the dispatcher is **OFF** again (`AGENT_DISPATCH_ENABLED` false); synthetic issues carry `test:synthetic` (2 minute lease, never applied to real tasks) and are closed. This describes the historical synthetic-test state, superseded by final acceptance above.

## D08 native Claude trigger: technical evidence (TEST ONLY; not real-task instructions)
The Claude Cloud routine (`issues.labeled`, label `dispatch:claude-test`, proven by #559) is only the **starter**. `scripts/governance/dispatch.mjs` stays the single authority; there is no second dispatcher and no polling.
- **Sender**: the dispatcher rebinds the webhook payload to GitHub's issues events API (`resolveNativeEvent`): actual label applier, exact label, API event id `native:<id>`. A mismatch or unreadable record is a refusal. The issue author is never consulted.
- **Ticket and lease**: on a valid event the dispatcher (Claude App identity) writes the bot-authored checkpoint with a 15-minute test lease bound to `native:<id>` plus a ticket comment that mentions no agent. Replays hit `duplicate_event`; a relabel during a live lease hits `lease_held`; HOLD, `ops:stop` and the `AGENT_DISPATCH_ENABLED` switch refuse. With dispatch OFF no ticket is written, so a session that starts anyway has nothing to verify and stops.
- **Session check**: `node scripts/governance/native-verify.mjs <issue>` must print `verdict=PASS` before the session reports. It requires an allowlisted event sender, a fresh event, a bot-authored ticket for that exact event, a live lease, no HOLD/stop and no earlier `<!-- d08:native-report native:<id> -->` report. A missing ticket (and only that) is re-checked for up to 2 minutes, because the session can start faster than the dispatcher run. With a valid ticket the verifier posts one claim as the App (`<!-- d08:native-claim native:<id> <nonce> -->`), verifies that it has the lowest comment id for that event, and rechecks the ticket before returning PASS.
- **GitHub CLI compatibility**: Run the verifier with the environment's existing `gh`. It reads event and comment pages using `gh api --paginate --jq`, which works on the Cloud executor's GitHub CLI 2.46. A failed page read stops verification.
- **Writeback**: the session reports once through `agent-ops` (`comment`), so the report is authored by the Claude App, not the shared Owner login. No key reaches the session.
- **Report, resume, recovery**: the session's report line `<!-- d08:native-report native:<id> -->` (authored by the App) releases the lease bound to that event, resets attempts and moves a RUNNING task to DONE. `DECISION APPROVE|REJECT` on a WAITING_DECISION native task, and the hourly watchdog on an expired native lease, restart the task by re-applying the trigger label as the App (no agent mention); the resulting App-originated event gets its own ticket and counts one attempt. Three starts without a report, or a relabel loop, escalate to HOLD with an Owner mention (the exception notice).
- **Test fixture**: `agent-dispatch.yml` `action=native-test-label` lets the Claude App apply `dispatch:claude-test` to an issue that carries `test:synthetic` (an App-originated event). Synthetic issues get a 4-minute native lease.
- **Codex**: the same dispatcher accepts `dispatch:codex-test` (agent codex, never mixed with the Claude label or `agent:claude`); `native-verify.mjs <issue> codex` and the Codex App identity do claim and report. The Codex starter is not verified: see [NATIVE_ROUTINE_PROMPT_CODEX.md](NATIVE_ROUTINE_PROMPT_CODEX.md).
- **Real-task entry (activation sequence, completed per final acceptance)**: real labels `dispatch:claude` / `dispatch:codex` (`REAL_LABELS`) run through the same dispatcher, ticket, claim and report. They need THREE switches (controlled activation approved in #535 comment 7289141547; all three switches accepted in the final record above): (1) `"real_dispatch": "enabled"` in `release/governance-policy.json` (reviewed PR), (2) `AGENT_DISPATCH_ENABLED=true`, (3) the Owner's routine configured for the real label and prompt ([package](NATIVE_ROUTINE_PROMPT.md#real-task-activation-package-applied)). A real label is refused on a `test:synthetic` fixture, without exactly one matching owner label, outside READY/RUNNING, under HOLD/`ops:stop` or a live lease; it moves READY to RUNNING with the full 90-minute lease. Only the Owner login starts a READY real task (Owner or interactive PM authorization); an agent App may only re-apply the label to restart a RUNNING one. A `<!-- d08:native-report native:<id> waiting -->` report moves the task to WAITING_DECISION (not DONE) and keeps the entry label in the checkpoint, so `DECISION APPROVE|REJECT` resumes through the same label. Sessions recheck their lease (`native-verify.mjs <issue> <agent> --lease native:<id>`) before every write, so a watchdog restart after lease expiry cannot overlap with a late writer. With real dispatch on, the old mention path never starts, resumes or retries a non-synthetic task. On completion and before a restart the dispatcher removes the trigger label first, so its own state labels start no extra starter run (the routine fires on any labeled event of an issue that carries its trigger label). Codex has no automatic starter (DEFERRED): a manually launched Codex session enters through `dispatch:codex` and `native-verify.mjs <issue> codex`.
- **Historical test state: real V1 dispatch was OFF; superseded by final acceptance above.** Codex manual entry has passed; native Codex start is DEFERRED.

### Native trigger test evidence (2026-11-30, real GitHub events, dispatch ON only for the test)
| Test | Fixture | Result | Evidence |
|---|---|---|---|
| Positive: ticket by the App, session reports once | #563 | PASS | dispatcher run [46450645016](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450645016); report [7283059083](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/563#issuecomment-7283059083) |
| Relabel inside a live lease: no second ticket, session stops | #563 | PASS | run [46450841844](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450841844) `lease_held` |
| HOLD: nothing written | #564 | PASS | runs [46450616124](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450616124), [46450845659](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450845659) `hold` |
| App-originated sender, forged sender, replay, stale, `ops:stop`, kill switch, metadata unavailable | unit | PASS | `scripts/governance/native-dispatch.test.mjs` (27 tests) |
| Real label event by an agent App; Owner device push; quota/overage; Codex native path | n/a | UNKNOWN | no tool in the agent session can produce or read them |
The routine prompt that runs `native-verify.mjs` and reports through the App is [NATIVE_ROUTINE_PROMPT.md](NATIVE_ROUTINE_PROMPT.md); the routine itself was created through the API, so only the Owner can apply it. This was the earlier setup state; the Owner later applied the prompt and App-authored reports were verified.

### Native routine E2E with the Owner-applied prompt (2026-11-30, synthetic #567, #568, #569, #573, #575; dispatch ON only for the test, OFF afterwards)
| Capability | Result | Evidence |
|---|---|---|
| App-originated trigger (the Claude App applies the label) | PASS: the routine fires for a bot sender (`fireReason: webhook`) and the dispatcher accepts it | #567 label event by `dongphugia-claude-agent[bot]`; clean run #575 (one ticket, one claim, one report, lease released, DONE) |
| Agent identity | PASS for ticket, claim, report and state: all authored by `dongphugia-claude-agent[bot]`; the session never holds a key | comments on #575. The shared Owner login remains only the human label applier |
| Duplicate protection | PASS: relabel inside a live lease refused `lease_held` (#568, run 46455553472 series); a duplicated delivery to two sessions is stopped by the claim (fix #572 after #567 ran twice) | #568, #567 |
| Auto Resume | PASS: `DECISION APPROVE` on WAITING_DECISION re-applies the label as the App, new ticket, report, DONE | #567 comments 7284105014 onward |
| Recovery / Handoff | PASS: watchdog on an expired lease restarts through the label and completes (#567); takeover needs no replay of finished work (lease released by the report) | #567 |
| HOLD / stop | PASS: nothing written, no session action | #569 |
| Exception notice | PARTIAL: retries exhausted or relabel loop escalate to HOLD with an Owner mention (unit tests, earlier real-event E2E #553/#554). Owner device push: UNKNOWN |  |
Defects found and fixed by this E2E: session faster than the ticket (#570, bounded wait), restart label run replaced by a later comment (#571, label applied last), one event started two sessions (#572, claim), report marker written as `event=native:ID` (#574).


## Final evidence and remaining gates (2026-12-01)
- Claude native start/resume/recovery: #575/#567; K1 #585, K2 #587 and concurrent claim #588 PASS; #581 bounded escalation PASS at dispatcher level. Specific #581 notification receipt unverified; PM synthetic push receipt confirmed. Routine may start on extra label events even with dispatch OFF; verifier fails closed; quota detail unknown. Serialize Agent Ops calls; wait for the prior run to finish.
- Actual Claude to manually launched Codex handoff #588: one Part 1 report, one Codex claim and one Part 2 report, no repeated Part 1; wrong-agent and replay refusal. #582 and #588 closed; #590 preserves pagination compatibility. No claim of reverse-direction real E2E or universal exactly-once delivery. Codex auto-start/resume/recovery and PM writeback DEFERRED.
- P0 #532: #589 merged 672762b6299d7422628a0df302811511326e68f6; TEST 46486464738 no-op; preflight 46486767497 bound to ledger; agent release record 7288234645; rollback 46487244274 success; agent postcheck role absent, 0 sessions and residual ACL; health 200. No reused GO and no Production apply for evidence. Source-side legacy credentials and remaining audit-only operator secret/workflow/environment require dependency verification, not blind deletion. Other roles out of scope.
- Access evidence: GitHub two agent Apps, currently three approved repositories; administration-write/All repositories residual risk accepted, do not expand scope. Both Cloudflare Worker throwaway write probes passed, R2 403; both Supabase TEST table probes passed, Production read probe passed, Production write via gated M6 demonstrated by Claude, not independently by Codex. Legacy secret cleanup 15/15 reported in [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535#issuecomment-7276425062); source revocation not implied. No new spend.
- Jira final delta: 50 issues (40 Done, 5 In Progress, 3 To Do, 2 In Review), 460 comments, 39 attachment records (38 stored; one too-large exclusion), 22 links, 309 changelog entries; [private index](https://github.com/tranhuunguyenhuy-hue/dongphugia-governance-archive/blob/main/jira/DPG/index.json), [exclusions](https://github.com/tranhuunguyenhuy-hue/dongphugia-governance-archive/blob/main/jira/DPG/EXCLUSIONS.md). No Jira deletion. Active work is preserved in the following map; archival statuses are historical, not an authorization to execute.

| Jira IDs | GitHub continuity / current restriction |
|---|---|
| DPG-8, DPG-47 | Project 03 Roadmap, #528 merged, #532 P0 cleanup complete only; remaining migration gates are not accepted by this closeout |
| DPG-42 | #523 open PREP ONLY; no merge or restart authorized |
| DPG-9, DPG-53 | Design historical acceptance and reset; no reopening earlier decisions |
| DPG-54, DPG-59 | [frozen design checkpoint](https://github.com/tranhuunguyenhuy-hue/dongphugia-design/blob/283cbb3da274f5b5e117b1dbfbd4b3b8756f7c93/docs/project-04-1/CHECKPOINT_2026-11-30.md), draft design PRs 12/16/18; HOLD |
| DPG-10 | Project 05 HOLD; separate prerequisites and authorization |
| DPG-11, DPG-12 | future Roadmap Projects 06/07, not started or authorized |

All 10 non-Done archive IDs mapped to existing continuity records; this does not certify live migration progress or source token revocation. Do not create duplicate tasks. GitHub is authoritative for new work; source token revocation is not independently certified.

Design evidence: [baseline 55-decision ID and seven-asset index](https://github.com/tranhuunguyenhuy-hue/dongphugia-design/blob/283cbb3da274f5b5e117b1dbfbd4b3b8756f7c93/docs/project-04-1/S0_BASELINE_AND_S1_HANDOFF.md) and frozen checkpoint above are authoritative at their stated scopes, subject to later accepted revisions. CL01–03 accepted; CL04/E3 candidate; G04 open; exact originals and private draft PRs preserved. 39 unique Markdown paths / 37 branches in [private inventory](https://github.com/tranhuunguyenhuy-hue/dongphugia-governance-archive/blob/main/governance/docs-inventory/dongphugia-design-7ad52588.json). [Private reconciliation record](https://github.com/tranhuunguyenhuy-hue/dongphugia-governance-archive/blob/76dda2f199558a26d2c92dea4ef8845ef57da475/governance/docs-inventory/535-design-and-jira-reconciliation.json): 39/39 distinct Markdown paths on the pinned checkpoint classified, 55/55 inherited decision IDs linked to their original evidence and exact historical artifact, 10/10 non-Done Jira IDs mapped. Historical versions retained; not all 311 branch/path versions individually reread. Design Lab handoff's Jira-first operating instruction is superseded by #535/checkpoint; update that wording only at authorized restart without changing its acceptance-only publishing rule. Two large G02 ZIP bytes and local-only WIP not independently accessible; no blanket claim of complete historical byte verification. No design acceptance or publishing from this record.

Final Hybrid acceptance is recorded above; #535 remains closed. Project 03 restart requires separate scope coordination; Project 04.1 and 05 remain HOLD. Historical evidence and limitations remain intact.
