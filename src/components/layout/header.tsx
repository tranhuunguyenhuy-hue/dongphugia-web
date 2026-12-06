/* eslint-disable @next/next/no-html-link-for-pages -- Intentional hard navigation for Home: avoid intermittent RSC Flight return failures on Production Workers. */
"use client"

import Link from "next/link"
import dynamic from "next/dynamic"
import { Phone, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useState, useEffect, useId } from "react"
import { CommerceCartIcon } from '@/components/commerce/cart-icon'
import { SearchBar } from '@/components/home/search-bar'
import { trackGenerateLead } from '@/lib/tracking'
import { MegaSaleLink } from './mega-sale-link'

import { NAV_MAIN_LINKS as NAV_LINKS, NAV_ABOUT_LINKS as ABOUT_LINKS, NAV_PRODUCT_CATEGORIES } from "@/config/site"

const MobileMenuSheet = dynamic(
    () => import('@/components/layout/mobile-menu-sheet').then((module) => module.MobileMenuSheet),
    { ssr: false },
)

function ProductsDropdown({ catalogue }: { catalogue: boolean }) {
    const [isOpen, setIsOpen] = useState(false)
    const menuId = useId()
    return (
        <div
            className="relative flex h-full items-center"
            onMouseEnter={() => setIsOpen(true)}
            onMouseLeave={() => setIsOpen(false)}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false) }}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    setIsOpen(false)
                    ;(event.currentTarget.querySelector('button') as HTMLButtonElement | null)?.focus()
                }
            }}
        >
            <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="flex h-[38px] items-center gap-1.5 rounded-full bg-transparent px-3 py-2 xl:px-4 text-[15px] font-medium leading-[20px] text-stone-700 transition-all duration-300 hover:bg-brand-50 hover:text-brand-600 focus:outline-none"
                aria-label="Xem sản phẩm"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                aria-controls={menuId}
            >
                Sản phẩm
                <ChevronDown className="h-4 w-4 transition-transform duration-300" />
            </button>
            <div id={menuId} role="menu" aria-label="Danh mục sản phẩm" aria-hidden={!isOpen} inert={!isOpen}
                className={`absolute left-0 top-full z-50 w-64 rounded-xl border border-stone-200 bg-white p-2 shadow-xl ${isOpen ? '' : 'hidden'}`}>
                {catalogue && (
                    <>
                        <Link href="/danh-muc" role="menuitem" prefetch={false} className="block rounded-lg px-4 py-3 hover:bg-brand-50">Danh mục sản phẩm</Link>
                        <Link href="/thuong-hieu" role="menuitem" prefetch={false} className="block rounded-lg px-4 py-3 hover:bg-brand-50">Thương hiệu</Link>
                    </>
                )}
                {NAV_PRODUCT_CATEGORIES.filter((category) => category.active).map((category) => (
                    <Link prefetch={false} key={category.href} href={category.href} role="menuitem" onClick={() => setIsOpen(false)}
                        className="block rounded-lg px-4 py-3 text-stone-800 hover:bg-brand-50 hover:text-brand-700 focus:bg-brand-50">
                        {category.label}
                    </Link>
                ))}
            </div>
        </div>
    )
}

function AboutDropdown() {
    const [isOpen, setIsOpen] = useState(false);
    const menuId = useId()
    return (
        <div
            className="relative h-full flex items-center"
            onMouseEnter={() => setIsOpen(true)}
            onMouseLeave={() => setIsOpen(false)}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    setIsOpen(false)
                    ;(event.currentTarget.querySelector('button') as HTMLButtonElement | null)?.focus()
                }
            }}
        >
            <button
                type="button"
                onClick={() => setIsOpen(true)}
                aria-expanded={isOpen}
                aria-controls={menuId}
                aria-haspopup="menu"
                className={`flex items-center gap-1.5 font-medium text-[15px] leading-[20px] focus:outline-none px-3 py-2 xl:px-4 transition-all duration-300 rounded-full h-[38px] ${isOpen ? 'bg-brand-50 text-brand-600' : 'bg-transparent text-stone-700 hover:bg-brand-50 hover:text-brand-600'}`}
            >
                Về chúng tôi
                <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            <div
                id={menuId}
                role="menu"
                aria-hidden={!isOpen}
                inert={!isOpen}
                className={`absolute top-[calc(50%+24px)] left-1/2 -translate-x-1/2 w-[220px] bg-white shadow-[0_12px_40px_rgba(0,0,0,0.08)] rounded-[16px] border border-stone-100 py-2 transition-all duration-300 z-50 origin-top ${isOpen ? 'opacity-100 visible translate-y-0 scale-100' : 'opacity-0 invisible translate-y-2 scale-95 pointer-events-none'}`}
            >
                {ABOUT_LINKS.map(link => (
                    <Link prefetch={false} key={link.href} href={link.href} role="menuitem" onClick={() => setIsOpen(false)} className="block px-4 py-2.5 text-[15px] font-medium text-stone-700 hover:bg-stone-50 hover:text-brand-600 transition-colors">
                        {link.label}
                    </Link>
                ))}
            </div>
        </div>
    )
}

export function Header({ commerce = false, catalogue = false }: { commerce?: boolean; catalogue?: boolean }) {
    const [isScrolled, setIsScrolled] = useState(false)
    const [mobileMenuRequested, setMobileMenuRequested] = useState(false)

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 20)
        }
        window.addEventListener("scroll", handleScroll)
        return () => window.removeEventListener("scroll", handleScroll)
    }, [])

    return (
        <>
            <header className="fixed w-full z-50 top-0 left-0 right-0 transition-all duration-300">
                {/* Navigation Bar */}
                <div className={`relative z-10 w-full transition-colors duration-300 ${isScrolled ? 'bg-white shadow-[0_4px_20px_rgba(0,0,0,0.08)]' : 'bg-white border-b border-stone-200'}`}>
                    <div className="max-w-[1280px] mx-auto px-6 lg:px-8">
                        <div className="h-[72px] lg:h-[88px] flex items-center justify-between gap-2 transition-all duration-300 w-full">
                            {/* Logo */}
                            {/* Use a full document navigation for Home: the client RSC return transition can fail under Production load. */}
                        <a href="/" className="flex min-w-0 items-center" aria-label="Đông Phú Gia - Trang chủ">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src="/images/Logo.png"
                                    alt="Đông Phú Gia"
                                    width={245}
                                    height={48}
                                    className="h-auto w-[204px] max-w-full object-contain lg:w-[245px]"
                                />
                            </a>

                            {/* Desktop Nav */}
                            <nav className="hidden h-full shrink-0 items-center lg:flex xl:gap-1" aria-label="Menu chính">
                                <ProductsDropdown catalogue={catalogue} />
                                <AboutDropdown />
                                {NAV_LINKS.map((link) => (
                                    <Link prefetch={false} key={link.href} href={link.href} className="px-3 py-2 xl:px-4 rounded-full font-medium text-[15px] leading-[20px] text-stone-700 hover:text-brand-600 hover:bg-brand-50 transition-all duration-300 h-[38px] flex items-center bg-transparent">
                                        {link.label}
                                    </Link>
                                ))}
                                <MegaSaleLink className="ml-1" />
                            </nav>

                            {/* Desktop: Search + Cart + CTA */}
                            <div className="hidden shrink-0 items-center gap-3 lg:flex xl:gap-4">
                                <SearchBar catalogue={catalogue} />
                                <div className="h-6 w-px bg-stone-200 ml-1"></div>
                                {commerce && <CommerceCartIcon />}
                                <Button asChild className="px-6 h-11 text-[15px] font-medium gap-2 bg-brand-700 hover:bg-brand-800 text-white rounded-full shadow-sm ml-2">
                                    <Link prefetch={false} href="/lien-he" aria-label="Liên hệ" onClick={() => trackGenerateLead('navbar_contact')}>
                                        Liên hệ
                                        <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
                                    </Link>
                                </Button>
                            </div>

                            {/* Mobile: Search + Cart + Menu */}
                            <div className="flex shrink-0 items-center gap-0.5 lg:hidden">
                                <MegaSaleLink className="mr-1 hidden min-[520px]:inline-flex" />
                                <SearchBar catalogue={catalogue} />
                                {commerce && <CommerceCartIcon />}
                                {mobileMenuRequested ? (
                                    <MobileMenuSheet initiallyOpen catalogue={catalogue} />
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setMobileMenuRequested(true)}
                                        className="flex h-11 w-11 items-center justify-center rounded-full text-stone-700 transition-colors hover:bg-stone-100 hover:text-brand-600"
                                        aria-label="Mở menu điều hướng"
                                    >
                                        <svg
                                            className="h-[22px] w-[22px]"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                        >
                                            <path d="M4 6h16M4 12h16M4 18h16" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </header>
        </>
    )
}
