import Link from 'next/link'
import { DesignV1Styles } from './styles'

export function EditorialDocument({ children }: { children: React.ReactNode }) {
  return (
    <section id="commerce-root" className="ed-root" data-ed-page="articles">
      <DesignV1Styles page="editorial" />
      <div className="ed-wrap">
        <nav className="ed-crumb" aria-label="Đường dẫn"><Link href="/">Trang chủ</Link></nav>
        <article className="ed-prose">{children}</article>
      </div>
    </section>
  )
}
