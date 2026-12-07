import { APPLICATIONS } from '@dpg/app-contracts'
import CanonicalPublicLayout from '@/app/(public)/layout'
import { Toaster } from '@/components/ui/sonner'
import { publicFontClasses } from '@/lib/public-typography'
import '../../app/globals.css'

export default function LegacyLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body data-application={APPLICATIONS.public.name} className={`${publicFontClasses} antialiased font-sans`}>
        <CanonicalPublicLayout>{children}</CanonicalPublicLayout>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  )
}
