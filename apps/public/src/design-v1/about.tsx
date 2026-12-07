import Link from 'next/link'
import { companyFacts, companyTimeline, companyValues } from '@/app/(public)/ve-chung-toi/company-content'
import { EditorialDocument } from './editorial-document'

export function DesignAbout() {
  return (
    <EditorialDocument>
      <p className="ed-kicker">Về chúng tôi</p>
      <h1>Hiểu bạn cần gì. <em>Kiến tạo</em> điều đó.</h1>
      <p className="ed-lede">Hơn một thập kỷ đồng hành cùng hàng nghìn công trình tại Đà Lạt và Tây Nguyên.</p>
      <h2>Những nguyên tắc dẫn đường chúng tôi</h2>
      {companyValues.map(value => <section key={value.num}><h3>{value.title}</h3><p>{value.desc}</p></section>)}
      <dl>{companyFacts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.end.toLocaleString('vi-VN')}{fact.suffix}</dd></div>)}</dl>
      <h2>Hơn một thập kỷ phát triển</h2>
      {companyTimeline.map(item => <section key={item.year}><h3>{item.year} · {item.title}</h3><p>{item.desc}</p></section>)}
      <Link className="ed-cta" href="/lien-he">Liên hệ tư vấn</Link>
    </EditorialDocument>
  )
}
