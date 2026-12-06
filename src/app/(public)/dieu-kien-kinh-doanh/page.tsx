import { Metadata } from 'next'
import { PolicyContent } from './policy-content'

export const metadata: Metadata = {
    title: 'Lĩnh vực Kinh doanh có Điều kiện',
    description: 'Thông tin về các lĩnh vực kinh doanh có điều kiện và chứng nhận đăng ký doanh nghiệp của Đông Phú Gia.',
    alternates: { canonical: '/dieu-kien-kinh-doanh' },
}

export default function ConditionalBusinessPage() {
    return (
        <article className="prose prose-stone max-w-4xl mx-auto py-16 px-6 sm:px-8 lg:px-12 prose-headings:font-semibold prose-a:text-brand-600">
            <PolicyContent legacy />
        </article>
    )
}
