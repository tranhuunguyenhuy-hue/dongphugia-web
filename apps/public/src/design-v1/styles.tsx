import manifest from './source-manifest.json'

// Native adapter for the actual-data catalogue markup; generated sheets stay untouched.
const CATALOGUE_ADAPTER = '/_design-v1/ca-adapter.css'
const WITH_ADAPTER = new Set<string>(['listing', 'home', 'pdp'])

export function DesignV1Styles({ page }: { page: keyof typeof manifest.pageStylesheets }) {
  const sheets: string[] = WITH_ADAPTER.has(page) ? [...manifest.pageStylesheets[page], CATALOGUE_ADAPTER] : manifest.pageStylesheets[page]
  return sheets.map((href, index) => (
    <link key={href} rel="stylesheet" href={href} precedence={`dpg-v1-${page}-${index}`} />
  ))
}
