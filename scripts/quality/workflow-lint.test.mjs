import { describe, it, expect } from 'vitest'
import { lintAll, lintWorkflow } from './workflow-lint.mjs'

const wrap = (steps) => `name: t\non: { workflow_dispatch: {} }\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n${steps}\n`

describe('workflow files (a broken file silently disables its lane)', () => {
  it('every workflow under .github/workflows is valid and structurally sound', () => {
    expect(lintAll()).toEqual([])
  })
})

describe('workflow lint catches the defect that broke the M4 release lane (#537)', () => {
  it('a step spliced into the middle of a `with:` block is invalid YAML', () => {
    const broken = wrap(`      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - name: Release actor policy
        env:
          ACTOR: x
        run: node a.mjs
          fetch-depth: 0`)
    const r = lintWorkflow('m4.yml', broken)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatch(/^m4\.yml: YAML /)
  })
  it('the corrected shape passes', () => {
    expect(lintWorkflow('m4.yml', wrap(`      - uses: actions/checkout@v4
        with:
          persist-credentials: false
          fetch-depth: 0
      - name: Release actor policy
        env:
          ACTOR: x
        run: node a.mjs`))).toEqual([])
  })
  it.each([
    ['a step with both uses and run', `      - uses: a/b@v1\n        run: echo`, 'exactly one of `uses` and `run`'],
    ['a step with neither', `      - name: nothing`, 'exactly one of `uses` and `run`'],
    ['with on a run step', `      - run: echo\n        with: { a: 1 }`, '`with` without `uses`'],
    ['shell without run', `      - uses: a/b@v1\n        shell: bash`, 'shell/working-directory without `run`'],
    ['duplicate step ids', `      - id: a\n        run: echo\n      - id: a\n        run: echo`, 'duplicates id a'],
  ])('flags %s', (_n, steps, msg) => {
    expect(lintWorkflow('x.yml', wrap(steps)).join('\n')).toContain(msg)
  })
  it('flags a duplicate mapping key, a missing jobs block and an unknown needs target', () => {
    expect(lintWorkflow('x.yml', 'name: t\non: push\njobs:\n  j:\n    runs-on: u\n    runs-on: v\n    steps:\n      - run: x\n')[0]).toMatch(/YAML/)
    expect(lintWorkflow('x.yml', 'name: t\non: push\n').join()).toContain('missing or empty `jobs`')
    expect(lintWorkflow('x.yml', 'name: t\non: push\njobs:\n  j:\n    runs-on: u\n    needs: [ghost]\n    steps:\n      - run: x\n').join()).toContain('unknown job ghost')
  })
})
