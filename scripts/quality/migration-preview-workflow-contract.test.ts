import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const workflow = readFileSync(resolve(process.cwd(), '.github/workflows/migration-preview.yml'), 'utf8')
const qualityWorkflow = readFileSync(resolve(process.cwd(), '.github/workflows/quality.yml'), 'utf8')
const changeGate = readFileSync(resolve(process.cwd(), 'scripts/app-foundation/preview-change-gate.mjs'), 'utf8')
const buildGuide = readFileSync(resolve(process.cwd(), 'docs/deploy/cloudflare-fixed-preview-production.md'), 'utf8')

describe('application CI workflow contract', () => {
  it('keeps required and risk-specific CI while selecting the exact PR head', () => {
    for (const marker of [
      'pull_request:',
      'branches: [main]',
      'fetch-depth: 0',
      'github.event.pull_request.base.sha',
      'github.event.pull_request.head.sha || github.sha',
      'preview-change-gate.mjs',
      "needs.repo-code-gate.outputs.ci_required == 'true'",
      "needs.repo-code-gate.outputs.integration_required == 'true'",
      "needs.repo-code-gate.outputs.b11_required == 'true'",
      'LEO561 database integration tests',
      'Regress request-owned DB scheduling in real workerd',
      'Local-only Preview gate',
    ]) expect(workflow).toContain(marker)

    for (const general of ['npm run lint', 'npm run typecheck', 'npm test']) {
      expect(qualityWorkflow).toContain(general)
    }
    expect(workflow).not.toContain('run: npm run lint')
    expect(workflow).not.toContain('run: npm run typecheck\n')
    expect(workflow).not.toMatch(/run: npm test$/m)
    expect(workflow).toContain('run: npm exec -- vitest run scripts/quality/leo561-canonical-v1-schema.test.ts scripts/migration/leo560-shadow-copy.integration.test.ts')
    expect(changeGate).toContain('source_sha: headSha')
  })

  it('has no external Preview trigger, candidate artifact upload, token, or Cloudflare API call', () => {
    expect(workflow).not.toContain('workflow_dispatch:')
    expect(workflow).not.toContain('actions/upload-artifact')
    expect(workflow).not.toMatch(/CLOUDFLARE|WRANGLER|workers\.dev|versions upload|wrangler deploy/i)
    expect(workflow).not.toContain('dongphugia-v1-public-preview')
    expect(workflow).not.toContain('public-preview.invalid')
    expect(workflow).toContain('without external Preview publication')
    expect(workflow).toContain('SKIPPED_UNRELATED_CHANGE')
  })

  it('documents the one fixed named Preview and keeps Production separate', () => {
    expect(buildGuide).toContain('named Preview `staging` INSIDE `dongphugia-v1-public-production`')
    expect(buildGuide).toContain('separate TEST PostgreSQL')
    expect(buildGuide).toContain('not root Next.js')
    expect(buildGuide).not.toContain('CLOUDFLARE_READONLY_DISCOVERY_TOKEN')
    expect(buildGuide).not.toContain('dongphugia-v1-public-preview')
  })
})
