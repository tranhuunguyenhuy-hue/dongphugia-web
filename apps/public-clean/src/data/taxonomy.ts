import raw from '../config/taxonomy.json'

export interface TaxType { id: string; label: string }
export interface TaxGroup { id: string; label: string; short: string; types: TaxType[] }

// Short rail labels exactly as approved in the Design Lab header (patterns/unified-header-uh02-r02).
const SHORT: Record<string, string> = {
  T03: 'Lavabo', T04: 'Vòi & sen', T08: 'Phụ kiện', T10: 'Phụ tùng & lắp đặt',
}
export const GROUPS: TaxGroup[] = (raw as { id: string; label: string; types: TaxType[] }[])
  .map(g => ({ ...g, short: SHORT[g.id] ?? g.label }))
// Header rail order as in the Design Lab.
export const RAIL_ORDER = ['T01', 'T05', 'T03', 'T04', 'T02', 'T06', 'T07', 'T08', 'T09', 'T10']
export const GROUP_BY_ID = new Map(GROUPS.map(g => [g.id, g]))
export const TYPE_BY_ID = new Map(GROUPS.flatMap(g => g.types.map(t => [t.id, { ...t, group: g.id }] as const)))

/** Route id (T04 or T04.01) -> concrete type48 values. */
export function typesFor(id: string): string[] | null {
  if (id === 'ALL') return GROUPS.flatMap(g => g.types.map(t => t.id))
  const g = GROUP_BY_ID.get(id)
  if (g) return g.types.map(t => t.id)
  return TYPE_BY_ID.has(id) ? [id] : null
}
export const groupOf = (type: string) => TYPE_BY_ID.get(type)?.group ?? type.slice(0, 3)

/** Route id from a URL segment, case-insensitively against the taxonomy (ids such as `T10.14a` carry a lowercase suffix). null = no such category. */
export function resolveTypeId(raw: string): string | null {
  const key = raw.toLowerCase()
  for (const id of [...GROUP_BY_ID.keys(), ...TYPE_BY_ID.keys()]) if (id.toLowerCase() === key) return id
  return null
}
