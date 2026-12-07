import Link from 'next/link'
import { DesignV1Styles } from './styles'

export function PublicStatus({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="ed-root">
      <DesignV1Styles page="editorial" />
      <div className="ed-wrap">
        <section className="ed-intro"><h1>{title}</h1>{children}</section>
        <section className="ed-end" aria-label="Điều hướng">
          <Link className="ed-cta" href="/">Trang chủ</Link>
          <Link className="ed-cta" href="/danh-muc">Danh mục</Link>
        </section>
      </div>
    </section>
  )
}
