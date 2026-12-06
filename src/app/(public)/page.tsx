import { connection } from "next/server"
import { Suspense } from "react"
import {
    getPublicHomeBanners,
    getPublicHomeContent,
} from "@dpg/public-home-runtime"
import { HomePromotion } from "@/components/home/home-promotion"
import { HeroBanner } from "@/components/home/hero-banner"
import { BrandSlider } from "@/components/home/brand-slider"
import { BlogSection } from "@/components/home/blog-section"
import { HomeCategoryBlockAlt } from "@/components/home/home-category-block-alt"
import { LazyContactSection } from "@/components/home/lazy-contact-section"

export { metadata, revalidate } from "@/lib/public-home-metadata"

async function HomepageContentSections() {
    const { categories, posts, previewNotice } = await getPublicHomeContent()
    return (
        <>
            {/* Brand Slider */}
            <div className="max-w-[1280px] mx-auto px-5">
                <BrandSlider />
            </div>

            {previewNotice ? (
                <aside
                    role="note"
                    className="mx-auto max-w-[1280px] rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950"
                >
                    {previewNotice}
                </aside>
            ) : null}

            {/* Featured Products (Khối 1) - Tạm ẩn để nghiên cứu thêm */}
            {/*
            {homeFeatured && homeFeatured.length > 0 && (
                <div className="max-w-[1280px] mx-auto px-5 mt-8">
                    <HomeFeaturedProducts products={homeFeatured} />
                </div>
            )}
            */}

            {/* Category Blocks (Khối 2-5) */}
            {categories.length > 0 && (
                <div className="max-w-[1280px] mx-auto px-5 py-6 lg:py-10 flex flex-col gap-12 lg:gap-16">
                    {categories.filter((cat) => cat.id !== 'gach-op-lat').map((cat) => (
                        <HomeCategoryBlockAlt key={cat.id} categoryData={cat} />
                    ))}
                </div>
            )}

            {/* Blog */}
            <BlogSection posts={posts} />

            {/* Contact Form */}
            <LazyContactSection />
        </>
    )
}

export default async function HomePage() {
    await connection()
    const banners = await getPublicHomeBanners()

    return (
        <div className="bg-white">
            <h1 className="sr-only">
                Đông Phú Gia - Vật liệu xây dựng cao cấp tại Đà Lạt
            </h1>
            {/* Hero Banner */}
            <div className="-mt-[126px] pt-[126px]">
                <section className="max-w-[1280px] mx-auto px-5 pt-8 pb-4 lg:pt-10 lg:pb-6">
                    <div className="w-full">
                        <HeroBanner banners={banners} />
                    </div>
                </section>
            </div>

            <Suspense
                fallback={<div className="min-h-screen" aria-hidden="true" />}
            >
                <HomepageContentSections />
            </Suspense>
            <HomePromotion />
        </div>
    )
}
