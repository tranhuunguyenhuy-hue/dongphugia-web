import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Chính sách Vận chuyển & Giao nhận',
    description: 'Chính sách về vận chuyển và giao nhận hàng hóa tại Đông Phú Gia.',
    alternates: { canonical: '/van-chuyen-giao-nhan' },
}

export default function DeliveryPolicyPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
