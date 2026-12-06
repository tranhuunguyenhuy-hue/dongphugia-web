import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Thông tin về Hàng hóa, Dịch vụ',
    description: 'Thông tin về hàng hóa, dịch vụ và sản phẩm do Đông Phú Gia cung cấp.',
    alternates: { canonical: '/thong-tin-hang-hoa' },
}

export default function ProductsInfoPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
