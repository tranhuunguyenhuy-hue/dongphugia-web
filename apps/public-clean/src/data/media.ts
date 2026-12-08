// Legacy Blog media (Release 01 #711). Stored Blog URLs still point at cdn.dongphugia.com.vn, which has no DNS record any more
// (docs/ops/m5-legacy-cdn-normalization-plan.md in dongphugia-web: same storage zone, served by the default pull zone).
// Same display normalisation as the legacy Public Blog: exact-origin substitution only, path/query/case never change; every other host is untouched.
const LEGACY_ORIGIN = 'https://cdn.dongphugia.com.vn/'
const PULL_ZONE_ORIGIN = 'https://dpg-products.b-cdn.net/'
export const legacyMedia = (href: string): string => (href.startsWith(LEGACY_ORIGIN) ? PULL_ZONE_ORIGIN + href.slice(LEGACY_ORIGIN.length) : href)
