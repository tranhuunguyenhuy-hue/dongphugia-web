# Governance v2.0: decision register, access matrix and activation state

Source: Owner-approved [#535](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/535) (D01–D09). The live agent policy is [AGENTS.md](../../AGENTS.md); this file is the register and the evidence record. No secrets here.

## Activation state (verified, not assumed)
| Part | State | Evidence |
|---|---|---|
| D01–D07 roles, authority, escalation (AGENTS.md v2) | **Active** (stage 1) | PR [#541](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/pull/541) |
| D02/D09 release authority: agent Apps may author release records and dispatch Production lanes | **Active** (`release/governance-policy.json` = `autonomous`) | positive test run [46392822526](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46392822526); negative test (legacy) run [46388893494](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46388893494) |
| D09 pre-change Production backup waiver | **Active** (`backup_gate` = `waived-d09`) | Owner waiver; recovery method UNVERIFIED |
| D06 Jira archive to the private repo | **Not done**: exporter in review ([#543](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/pull/543)); needs Jira read secrets | n/a |
| D08 automatic dispatch (`agent-dispatch.yml`) | **OFF** (`AGENT_DISPATCH_ENABLED` false) | state machine PASS end to end (below); starting the agent from the dispatch comment is not proven |
| P0 audit role cleanup | **Open**: role is NOLOGIN; drop pending a rollback record | #532 |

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
| D08 | Event-driven, GitHub-only state, six capabilities, no AI polling, no new spend |
| D09 | Autonomous infrastructure access for both agents, upfront and project-scoped; manual GO/UAT/PR approvals removed after the replacement is validated; pre-change backup waiver for the development phase |

Escalation: technical → resolve; serious incident → contain, then notify PM and Owner; product/design ambiguity → PM; business rule, scope, budget, account-exclusive action → Owner; unsafe or unrecoverable → `state:HOLD` and Owner.

## Access matrix (probes [46389654903](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46389654903), [46396168860](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46396168860), identity [46387436298](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46387436298); Claude and Codex are identical)
| Platform | Read | Write | Notes |
|---|---|---|---|
| GitHub (own App per agent: `dongphugia-claude-agent`, `dongphugia-codex-agent`) | PASS | PASS | exactly 3 repos; WARN: `administration=write`, install "All repositories" |
| Supabase TEST | PASS | PASS (temporary table) | Production is read-only in probes |
| Supabase Production | PASS | not probed | the PAT is organisation-wide, so TEST/Production is procedural |
| Cloudflare Workers, Hyperdrive, Access, DNS | PASS | PASS (throwaway Worker) | Billing Read kept by the Owner |
| Cloudflare R2 | 403 | n/a | not used by the repository |
| Bunny | UNKNOWN | UNKNOWN | no agent credential |
| Production SQL | n/a | via the M6 lane | no agent database login; `M6_OPERATOR_DATABASE_URL` still exists |

Environments carry no required reviewers (inventory run [46388712041](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46388712041)); the gates in code are the control. Agent identities are separate GitHub Apps, but interactive agent sessions may still act through the Owner login, which is not independent identity.

## Gate inventory
| Gate | State |
|---|---|
| Release author and actor | Owner, plus both agent Apps when `autonomous`; Owner `NO-GO`/`GO-PROD-REVOKE`/`UAT FAIL` always win |
| Pre-change Production backup proof | waived while `waived-d09` |
| Target, SHA, `quality`, plan digest, drift, ledger, dependency order, `main` HEAD, concurrency | unchanged, enforced in code |
| Separate `STEP-GO` / `ROLLBACK-GO` comments | replaced by code checks under `step_approval: automated` (TEST chain at this SHA, fresh preflight, plan pre/postcheck and drift, rollback only of an applied step with an SQL rollback, no runtime dependent); an interactive session's permission control had refused an agent that posted such a comment itself, which is why the requirement moved into code |
| Manual dispatch / manual SQL | agent Apps dispatch through `agent-ops.yml` |

## D08 capabilities: end-to-end evidence (2026-11-30, synthetic issues #553 and #554, real GitHub events, dispatcher switched on only for the test)
| Capability | Result | Evidence |
|---|---|---|
| Auto Dispatch: decision and state change | **PASS** | `state:READY` → dispatch comment, `state:RUNNING`, durable checkpoint with lease and attempt count; Codex-owned (#553) and Claude-owned (#554) tasks dispatched independently |
| Auto Dispatch: the agent actually starts | **FAIL / UNKNOWN** | no agent reacted to the dispatch comments written by the agent App (no connector reply, no reaction). A Claude start needs `claude-code-action` plus `CLAUDE_CODE_OAUTH_TOKEN`; a Codex start needs a Codex cloud environment and may ignore App-authored mentions |
| Resume | **PASS** (state machine) | #554: `WAITING_DECISION` → an arbitrary instruction is ignored → `DECISION APPROVE` → `resume_approve` dispatch, `state:RUNNING` |
| Handoff / takeover | **PASS** | #553: owner label changed to the other agent while the lease was live → refused (`lease_held`); after expiry the watchdog dispatched the other agent (`lease_expired_retry`, attempt 2) |
| Escalation | **PASS** | #553: after 3 attempts → `state:HOLD` and an Owner mention (`retries_exhausted`); a further watchdog run on the HOLD task only logs `hold` |
| Notification | **PARTIAL** | the Owner is mentioned by an App comment; delivery to the Owner's device was not independently verified; there is no event channel to ChatGPT (fallback: mentions and GitHub Mobile) |
| Recovery | **PASS** | lease expiry, bounded retries (3), HOLD, no infinite retry |

Negative tests observed with real events: duplicate/replayed event (rerun of the READY run → `duplicate_event`, nothing written); live lease not taken over (`lease_held`); `state:HOLD` + `state:READY` never starts (`hold`, `ambiguous_state`); `ops:stop` (`kill_switch`); arbitrary comment text while waiting ignored (`no_decision_line`); the dispatcher's own label and comment events do not loop (`unhandled_event`, `not_waiting`, `handoff_recorded`); with `AGENT_DISPATCH_ENABLED` false the run is skipped. Covered by unit tests only: actor outside the allow-list, stale and future-dated events, forged or corrupt checkpoints, two owners, manual watchdog on a non-synthetic issue.

Cost and safety: every decision is deterministic code with no model call; each run took seconds of free Actions time; the schedule is hourly and only expires leases; the dispatcher is **OFF** again (`AGENT_DISPATCH_ENABLED` false); synthetic issues carry `test:synthetic` (2 minute lease, never applied to real tasks) and are closed. Dispatch stays off for real work until an agent can be started by the dispatch comment.

## D08 native Claude trigger: reconciliation with the dispatcher (TEST ONLY)
The Claude Cloud routine (`issues.labeled`, label `dispatch:claude-test`, proven by #559) is only the **starter**. `scripts/governance/dispatch.mjs` stays the single authority; there is no second dispatcher and no polling.
- **Sender**: the dispatcher rebinds the webhook payload to GitHub's issues events API (`resolveNativeEvent`): actual label applier, exact label, API event id `native:<id>`. A mismatch or unreadable record is a refusal. The issue author is never consulted.
- **Ticket and lease**: on a valid event the dispatcher (Claude App identity) writes the bot-authored checkpoint with a 15-minute test lease bound to `native:<id>` plus a ticket comment that mentions no agent. Replays hit `duplicate_event`; a relabel during a live lease hits `lease_held`; HOLD, `ops:stop` and the `AGENT_DISPATCH_ENABLED` switch refuse. With dispatch OFF no ticket is written, so a session that starts anyway has nothing to verify and stops.
- **Session check**: `node scripts/governance/native-verify.mjs <issue>` must print `verdict=PASS` before the session reports. It requires an allowlisted event sender, a fresh event, a bot-authored ticket for that exact event, a live lease, no HOLD/stop and no earlier `<!-- d08:native-report native:<id> -->` report. A missing ticket (and only that) is re-checked for up to 2 minutes, because the session can start faster than the dispatcher run. With a valid ticket the verifier posts one claim as the App (`<!-- d08:native-claim native:<id> <nonce> -->`), verifies that it has the lowest comment id for that event, and rechecks the ticket before returning PASS.
- **GitHub CLI compatibility**: Run the verifier with the environment's existing `gh`. It reads event and comment pages using `gh api --paginate --jq`, which works on the Cloud executor's GitHub CLI 2.46. A failed page read stops verification.
- **Writeback**: the session reports once through `agent-ops` (`comment`), so the report is authored by the Claude App, not the shared Owner login. No key reaches the session.
- **Report, resume, recovery**: the session's report line `<!-- d08:native-report native:<id> -->` (authored by the App) releases the lease bound to that event, resets attempts and moves a RUNNING task to DONE. `DECISION APPROVE|REJECT` on a WAITING_DECISION native task, and the hourly watchdog on an expired native lease, restart the task by re-applying the trigger label as the App (no agent mention); the resulting App-originated event gets its own ticket and counts one attempt. Three starts without a report, or a relabel loop, escalate to HOLD with an Owner mention (the exception notice).
- **Test fixture**: `agent-dispatch.yml` `action=native-test-label` lets the Claude App apply `dispatch:claude-test` to an issue that carries `test:synthetic` (an App-originated event). Synthetic issues get a 4-minute native lease.
- **Codex**: the same dispatcher accepts `dispatch:codex-test` (agent codex, never mixed with the Claude label or `agent:claude`); `native-verify.mjs <issue> codex` and the Codex App identity do claim and report. The Codex starter is not verified: see [NATIVE_ROUTINE_PROMPT_CODEX.md](NATIVE_ROUTINE_PROMPT_CODEX.md).
- **Real V1 dispatch stays OFF.** Only TEST labels are wired (`NATIVE_LABELS`). Codex needs its own native verification.

### Native trigger test evidence (2026-11-30, real GitHub events, dispatch ON only for the test)
| Test | Fixture | Result | Evidence |
|---|---|---|---|
| Positive: ticket by the App, session reports once | #563 | PASS | dispatcher run [46450645016](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450645016); report [7283059083](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/563#issuecomment-7283059083) |
| Relabel inside a live lease: no second ticket, session stops | #563 | PASS | run [46450841844](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450841844) `lease_held` |
| HOLD: nothing written | #564 | PASS | runs [46450616124](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450616124), [46450845659](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/actions/runs/46450845659) `hold` |
| App-originated sender, forged sender, replay, stale, `ops:stop`, kill switch, metadata unavailable | unit | PASS | `scripts/governance/native-dispatch.test.mjs` (27 tests) |
| Real label event by an agent App; Owner device push; quota/overage; Codex native path | n/a | UNKNOWN | no tool in the agent session can produce or read them |
The routine prompt that runs `native-verify.mjs` and reports through the App is [NATIVE_ROUTINE_PROMPT.md](NATIVE_ROUTINE_PROMPT.md); the routine itself was created through the API, so only the Owner can apply it. Until then the writeback is the shared Owner login (PARTIAL).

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
