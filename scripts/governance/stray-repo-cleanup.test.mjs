import { describe, it, expect } from 'vitest'
import { guard, NAME } from './stray-repo-cleanup.mjs'

const now = Date.parse('2026-11-30T11:00:00Z')
const ok = { full_name: `tranhuunguyenhuy-hue/${NAME}`, size: 0, fork: false, forks_count: 0, stargazers_count: 0, open_issues_count: 0, has_pages: false, created_at: '2026-11-30T10:50:00Z' }
describe('stray repository guard', () => {
  it('allows only the exact empty, recent, inactive repository', () => {
    expect(guard(ok, now)).toBeNull()
    expect(guard(null, now)).toBe('ABSENT')
    expect(guard({ ...ok, full_name: 'tranhuunguyenhuy-hue/dongphugia-web' }, now)).toBe('WRONG_REPOSITORY')
    expect(guard({ ...ok, size: 5 }, now)).toBe('NOT_EMPTY')
    expect(guard({ ...ok, open_issues_count: 1 }, now)).toBe('HAS_ACTIVITY')
    expect(guard({ ...ok, created_at: '2026-11-29T00:00:00Z' }, now)).toBe('NOT_RECENT')
  })
})
