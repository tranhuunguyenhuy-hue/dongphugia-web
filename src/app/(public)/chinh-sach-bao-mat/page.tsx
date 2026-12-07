import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Chính sách Bảo mật Thông tin',
    description: 'Chính sách bảo vệ thông tin và quyền riêng tư của khách hàng tại Đông Phú Gia.',
    alternates: { canonical: '/chinh-sach-bao-mat' },
}

export default function PrivacyPolicyPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
