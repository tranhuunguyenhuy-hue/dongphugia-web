import { APPLICATIONS } from '@dpg/app-contracts'
import { commerceEnabled } from '@/lib/commerce/flags'
import manifest from './source-manifest.json'
import { PublicShell } from './public-shell'

export default function DesignV1Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" data-dpg-public-shell="public" data-mega-variant="A">
      <head>
        {manifest.stylesheets.map((sheet, index) => (
          <link key={sheet} rel="stylesheet" href={sheet} precedence={`dpg-v1-${index}`} />
        ))}
        <link rel="stylesheet" href="/_design-v1/shell-base.css" precedence="dpg-v1-2" />
      </head>
      <body data-application={APPLICATIONS.public.name} className="dpg-v1-public">
        <PublicShell commerce={commerceEnabled()}>{children}</PublicShell>
      </body>
    </html>
  )
}
