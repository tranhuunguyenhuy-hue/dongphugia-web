import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Thông tin về Giá',
    description: 'Chính sách và thông tin về giá bán các sản phẩm tại Đông Phú Gia.',
    alternates: { canonical: '/thong-tin-gia' },
}

export default function PricingInfoPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
