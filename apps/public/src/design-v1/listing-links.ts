export type ListingQuery = Record<string, string | string[] | undefined>

export function snapshotListingHref(path: string, current: ListingQuery, changes: ListingQuery) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...current, ...changes })) {
    if (value === undefined || value === '') continue
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item)
  }
  return params.size ? `${path}?${params}` : path
}
