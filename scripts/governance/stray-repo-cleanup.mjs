// One-off (#535): removes the empty repository `dpg-should-not-exist` that an earlier access-probe run created by mistake (run 46403386311).
// Hard-coded name and strict guards: it must be owned by the Owner, empty, recent and carry no issues, forks or stars. Delete this file after use.
import { installationToken, gh } from './github-app.mjs'

const OWNER = 'tranhuunguyenhuy-hue'
export const NAME = 'dpg-should-not-exist'

/** Pure guard. Returns null when the repository is safe to delete, else a reason. */
export function guard(repo, now = Date.now()) {
  if (!repo) return 'ABSENT'
  if (repo.full_name !== `${OWNER}/${NAME}`) return 'WRONG_REPOSITORY'
  if (repo.size !== 0) return 'NOT_EMPTY'
  if (repo.fork || repo.forks_count || repo.stargazers_count || repo.open_issues_count || repo.has_pages) return 'HAS_ACTIVITY'
  if (!(now - Date.parse(repo.created_at) < 6 * 3600 * 1000)) return 'NOT_RECENT'
  return null
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let token
  try {
    ({ token } = await installationToken({ appId: process.env.CLAUDE_AGENT_APP_ID, privateKey: process.env.CLAUDE_AGENT_APP_KEY, owner: OWNER, repo: 'dongphugia-web' }))
    console.log(`::add-mask::${token}`)
    const r = await gh(`/repos/${OWNER}/${NAME}`, { token })
    const why = r.status === 200 ? guard(r.json) : 'ABSENT'
    if (why) { console.log(`STRAY_REPO status=SKIP reason=${why}`); process.exitCode = why === 'ABSENT' ? 0 : 1 }
    else if (process.env.MODE === 'apply') {
      const d = await gh(`/repos/${OWNER}/${NAME}`, { token, method: 'DELETE' })
      const after = await gh(`/repos/${OWNER}/${NAME}`, { token })
      console.log(`STRAY_REPO delete=${d.status} after=${after.status}`); process.exitCode = d.status === 204 && after.status === 404 ? 0 : 1
    } else console.log('STRAY_REPO dry-run: guards passed, would delete')
  } catch (e) { console.log(`STRAY_REPO status=FAIL reason=${String(e.message).slice(0, 40)}`); process.exitCode = 1 }
  finally { if (token) await gh('/installation/token', { token, method: 'DELETE' }).catch(() => {}) }
}
