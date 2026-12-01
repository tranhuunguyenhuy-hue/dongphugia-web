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
