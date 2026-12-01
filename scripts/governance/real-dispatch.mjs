// D08 Hybrid (#535): second, committed switch for real-task entry labels. The repository variable AGENT_DISPATCH_ENABLED turns the
// dispatcher on; real labels (dispatch:claude, dispatch:codex) are additionally accepted only when release/governance-policy.json says
// `"real_dispatch": "enabled"`. That file changes only through a reviewed PR, so turning the dispatcher on for a synthetic test can never
// accept real work. Missing, unreadable or any other value = off (fail closed).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const parseRealDispatch = (json) => json?.schema === 1 && json?.real_dispatch === 'enabled'
export function realDispatchEnabled(root = process.cwd()) {
  try { return parseRealDispatch(JSON.parse(readFileSync(join(root, 'release/governance-policy.json'), 'utf8'))) } catch { return false }
}
