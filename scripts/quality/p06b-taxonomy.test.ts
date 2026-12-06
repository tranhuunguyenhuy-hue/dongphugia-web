import { expect, it } from 'vitest'
import taxonomy from '../../apps/public/src/config/ca-taxonomy.json'
import { GROUPS } from '../../supabase/functions/_shared/catalogue/taxonomy-48.mjs'

it('projects the canonical CA taxonomy without importing Supabase code into Public', () => {
  const source = GROUPS as readonly [string, string, [string, string][]][]
  expect(taxonomy).toEqual(source.map(([id, label, children]) => ({
    id, label, types: children.map(([id, label]) => ({ id, label })),
  })))
  expect(taxonomy).toHaveLength(10)
  expect(taxonomy.flatMap(group => group.types)).toHaveLength(48)
})
