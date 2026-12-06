import manifest from './source-manifest.json'

export function DesignV1Styles({ page }: { page: keyof typeof manifest.pageStylesheets }) {
  return manifest.pageStylesheets[page].map((href, index) => (
    <link key={href} rel="stylesheet" href={href} precedence={`dpg-v1-${page}-${index}`} />
  ))
}
