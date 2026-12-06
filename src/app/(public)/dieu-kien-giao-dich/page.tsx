import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Điều kiện Giao dịch Chung',
    description: 'Thông tin về điều kiện giao dịch chung tại Đông Phú Gia.',
    alternates: { canonical: '/dieu-kien-giao-dich' },
}

export default function TermsAndConditionsPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
