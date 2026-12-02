import { describe, it, expect } from 'vitest'
import { validateRequest } from './agent-ops.mjs'

describe('D08/D09 agent-ops request validation', () => {
  it('allows an allow-listed workflow with allow-listed inputs', () => {
    expect(validateRequest({ agent: 'codex', action: 'dispatch', workflow: 'agent-identity-probe.yml', inputs: { write_issue: '537' } })).toBeNull()
  })
  it('refuses unknown agent, workflow, input key, unsafe value, mentions and bad issue numbers', () => {
    expect(validateRequest({ agent: 'x', action: 'dispatch', workflow: 'agent-identity-probe.yml', inputs: {} })).toBe('AGENT_INVALID')
    expect(validateRequest({ agent: 'claude', action: 'dispatch', workflow: 'quality.yml', inputs: {} })).toBe('WORKFLOW_NOT_ALLOWED')
    expect(validateRequest({ agent: 'claude', action: 'dispatch', workflow: 'm4-production-backup.yml', inputs: { sql: 'drop' } })).toBe('INPUT_NOT_ALLOWED:sql')
    expect(validateRequest({ agent: 'claude', action: 'dispatch', workflow: 'm4-production-backup.yml', inputs: { operation: 'probe; rm -rf /' } })).toBe('INPUT_VALUE_INVALID:operation')
    expect(validateRequest({ agent: 'claude', action: 'dispatch', workflow: 'm4-production-backup.yml', inputs: { operation: 1 } })).toBe('INPUT_VALUE_INVALID:operation')
    expect(validateRequest({ agent: 'claude', action: 'comment', issue: '535', body: 'hi @codex do X' })).toBe('AGENT_MENTION_NOT_ALLOWED')
    expect(validateRequest({ agent: 'claude', action: 'comment', issue: '0', body: 'x' })).toBe('ISSUE_INVALID')
    expect(validateRequest({ agent: 'claude', action: 'rm', issue: '1', body: 'x' })).toBe('ACTION_INVALID')
    expect(validateRequest({ agent: 'codex', action: 'inventory' })).toBeNull()
    expect(validateRequest({ agent: 'claude', action: 'variable', name: 'AGENT_DISPATCH_ENABLED', value: 'true' })).toBeNull()
    expect(validateRequest({ agent: 'claude', action: 'variable', name: 'AGENT_DISPATCH_ENABLED', value: 'false' })).toBeNull()
    expect(validateRequest({ agent: 'claude', action: 'variable', name: 'ANYTHING_ELSE', value: 'true' })).toBe('VARIABLE_NOT_ALLOWED')
    expect(validateRequest({ agent: 'claude', action: 'variable', name: 'AGENT_DISPATCH_ENABLED', value: '1' })).toBe('VARIABLE_NOT_ALLOWED')
  })
})

describe('Agent Ops: fixed Staging lane (v1-fixed-preview.yml)', () => {
  const sha = 'a1a443e455b98390da888527b71555dd4501feb2'
  const digest = 'c6a1e61c4ce27844727c473385142b32dcec40cb2d697a905ac600b4aabb603e'
  const req = (inputs, agent = 'claude') => validateRequest({ agent, action: 'dispatch', workflow: 'v1-fixed-preview.yml', inputs })

  it('lets both agents build, publish and UAT-lock the combined Worker with an exact SHA and an optional plan', () => {
    for (const agent of ['claude', 'codex']) {
      expect(req({ approved_source_sha: sha, operation: 'prepare-m3' }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'publish-m3', plan_id: 'test-ca-m1-deploy', plan_digest: digest }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'lock-uat', uat_issue: '618' }, agent)).toBeNull()
    }
  })
  it('keeps the legacy M2 snapshot operations (Production read) unreachable', () => {
    for (const operation of ['verify-read-access', 'capture-snapshot', 'prepare-preview', 'publish']) {
      expect(req({ approved_source_sha: sha, operation })).toBe('INPUT_VALUE_INVALID:operation')
    }
  })
  it('requires the operation (no fallback to the workflow default) and the exact SHA', () => {
    expect(req({ approved_source_sha: sha })).toBe('INPUT_REQUIRED:operation')
    expect(req({ operation: 'publish-m3' })).toBe('INPUT_REQUIRED:approved_source_sha')
    expect(req({})).toBe('INPUT_REQUIRED:approved_source_sha')
  })
  it('refuses malformed values and unknown inputs', () => {
    expect(req({ approved_source_sha: 'main', operation: 'publish-m3' })).toBe('INPUT_VALUE_INVALID:approved_source_sha')
    expect(req({ approved_source_sha: sha.toUpperCase(), operation: 'publish-m3' })).toBe('INPUT_VALUE_INVALID:approved_source_sha')
    expect(req({ approved_source_sha: sha, operation: 'publish-m3', plan_digest: 'abc' })).toBe('INPUT_VALUE_INVALID:plan_digest')
    expect(req({ approved_source_sha: sha, operation: 'publish-m3', plan_id: '../x' })).toBe('INPUT_VALUE_INVALID:plan_id')
    expect(req({ approved_source_sha: sha, operation: 'lock-uat', uat_issue: '0' })).toBe('INPUT_VALUE_INVALID:uat_issue')
    expect(req({ approved_source_sha: sha, operation: 'lock-uat', uat_issue: '618; rm' })).toBe('INPUT_VALUE_INVALID:uat_issue')
    expect(req({ approved_source_sha: sha, operation: 'publish-m3', ref: 'x' })).toBe('INPUT_NOT_ALLOWED:ref')
  })
})

describe('Agent Ops: TEST catalogue import lane (m3-test-catalogue-import.yml)', () => {
  const sha = 'b137f9a23a8c07b440be328b7c2a2a10be1e3dab'
  const bundle = '4979ab24eb137150d3cf645f47fcabbf5b9bf71dd3731cd02781866093367195'
  const upload = 'cb7fa4fe-9bff-4482-aed6-0354ec54e846'
  const req = (inputs, agent = 'claude') => validateRequest({ agent, action: 'dispatch', workflow: 'm3-test-catalogue-import.yml', inputs })

  it('lets both agents run the four operations with the pinned upload', () => {
    for (const agent of ['claude', 'codex']) {
      expect(req({ approved_source_sha: sha, operation: 'status' }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'import', upload_id: upload, bundle_sha256: bundle, uat_issue: '618' }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'rollback-latest' }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'discard', upload_id: upload }, agent)).toBeNull()
    }
  })
  it('lets both agents run the M2 operations; a patch id is a positive integer', () => {
    for (const agent of ['claude', 'codex']) {
      for (const operation of ['m2-status', 'm2-normalize', 'm2-rollback']) expect(req({ approved_source_sha: sha, operation }, agent)).toBeNull()
      expect(req({ approved_source_sha: sha, operation: 'm2-apply-patch', patch_id: '12' }, agent)).toBeNull()
    }
    expect(req({ approved_source_sha: sha, operation: 'm2-apply-patch', patch_id: '0' })).toBe('INPUT_VALUE_INVALID:patch_id')
    expect(req({ approved_source_sha: sha, operation: 'm2-apply-patch', patch_id: '1; drop' })).toBe('INPUT_VALUE_INVALID:patch_id')
  })
  it('lets both agents send the small pinned voucher payload (long base64 only for that one input), and refuses anything else long or malformed', () => {
    const digest = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'
    const b64 = 'H4sIAAAAAAAAA'.repeat(3000) // 39,000 characters
    for (const agent of ['claude', 'codex']) expect(req({ approved_source_sha: sha, operation: 'm2-commercial', payload_gz_b64: b64, payload_sha256: digest }, agent)).toBeNull()
    expect(req({ approved_source_sha: sha, operation: 'm2-commercial', payload_gz_b64: 'A'.repeat(56001), payload_sha256: digest })).toBe('INPUT_VALUE_INVALID:payload_gz_b64')
    expect(req({ approved_source_sha: sha, operation: 'm2-commercial', payload_gz_b64: 'not base64!', payload_sha256: digest })).toBe('INPUT_VALUE_INVALID:payload_gz_b64')
    expect(req({ approved_source_sha: sha, operation: 'm2-commercial', payload_gz_b64: 'QUJD', payload_sha256: 'abc' })).toBe('INPUT_VALUE_INVALID:payload_sha256')
    expect(req({ approved_source_sha: sha, operation: 'status', bundle_sha256: 'x'.repeat(201) })).toBe('INPUT_VALUE_INVALID:bundle_sha256') // every other input stays capped at 200
  })
  it('requires the operation and the exact SHA, and refuses any other operation or malformed value or input', () => {
    expect(req({ approved_source_sha: sha })).toBe('INPUT_REQUIRED:operation')
    expect(req({ operation: 'status' })).toBe('INPUT_REQUIRED:approved_source_sha')
    expect(req({ approved_source_sha: sha, operation: 'import-all' })).toBe('INPUT_VALUE_INVALID:operation')
    expect(req({ approved_source_sha: sha, operation: 'import', upload_id: 'x' })).toBe('INPUT_VALUE_INVALID:upload_id')
    expect(req({ approved_source_sha: sha, operation: 'import', upload_id: upload, bundle_sha256: 'abc' })).toBe('INPUT_VALUE_INVALID:bundle_sha256')
    expect(req({ approved_source_sha: sha, operation: 'status', uat_issue: '0' })).toBe('INPUT_VALUE_INVALID:uat_issue')
    expect(req({ approved_source_sha: sha, operation: 'status', sql: 'drop table x' })).toBe('INPUT_NOT_ALLOWED:sql')
    expect(req({ approved_source_sha: sha, operation: 'status', database_url: 'x' })).toBe('INPUT_NOT_ALLOWED:database_url')
  })
})
