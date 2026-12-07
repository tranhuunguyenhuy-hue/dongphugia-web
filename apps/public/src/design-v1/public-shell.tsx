'use client'

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useCommerceCart } from '@/lib/commerce/cart-store'
import taxonomy from '../config/ca-taxonomy.json'
import type { SnapshotSearchProduct } from '../runtime/public-snapshot-catalogue'
import fragments from './shell-fragments.json'
import { mountHeaderRail } from './header-rail'

type Layer = { kind: 'search'; focusInput: boolean } | { kind: 'menu'; group: string }

const catalogueHref = (type: string) => '/danh-muc?' + new URLSearchParams({ type })

function SearchBox({ focusInput }: { focusInput: boolean }) {
  const [query, setQuery] = useState('')
  const [composing, setComposing] = useState(false)
  const [response, setResponse] = useState<{ query: string; results: SnapshotSearchProduct[] }>()
  const [failedQuery, setFailedQuery] = useState('')
  const normalized = query.trim()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusInput) input.current?.focus({ preventScroll: true })
  }, [focusInput])

  useEffect(() => {
    if (normalized.length < 2 || composing) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const result = await fetch('/api/search?' + new URLSearchParams({ q: normalized, limit: '6' }), { signal: controller.signal })
        if (!result.ok) throw new Error('SEARCH_UNAVAILABLE')
        const data = await result.json() as { results: SnapshotSearchProduct[] }
        if (!controller.signal.aborted) {
          setResponse({ query: normalized, results: data.results })
          setFailedQuery('')
        }
      } catch {
        if (!controller.signal.aborted) setFailedQuery(normalized)
      }
    }, 180)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [normalized, composing])

  return (
    <section className="search-body">
      <form id="search-form" role="search" action="/tim-kiem" onSubmit={event => {
        if (composing || normalized.length < 2) event.preventDefault()
      }}>
        <div className="search-form-row">
          <div className="expanded-field">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.2 4.2" /></svg>
            <input ref={input} id="q" type="search" name="q" autoComplete="off" autoCapitalize="off"
              spellCheck={false} enterKeyHint="search" maxLength={120} placeholder="Tìm tên, mã sản phẩm…"
              aria-label="Tìm tên, mã sản phẩm" value={query} onChange={event => setQuery(event.target.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={event => { setQuery(event.currentTarget.value); setComposing(false) }} />
          </div>
          <button type="submit">Tìm kiếm</button>
        </div>
      </form>
      <div id="suggest" aria-live="polite">
        {normalized.length >= 2 && failedQuery === normalized && <p role="status">Chưa tải được kết quả.</p>}
        {!composing && response?.query === normalized && (
          <section className="results-group product-results" aria-label="Sản phẩm">
            {response.results.length ? response.results.map(product => (
              <div className="row" key={product.id}>
                <a href={product.url}><strong>{product.name}</strong><span>{product.sku}</span></a>
              </div>
            )) : <p>Không có sản phẩm phù hợp.</p>}
          </section>
        )}
      </div>
    </section>
  )
}

export function PublicShell({ children, commerce }: { children: ReactNode; commerce: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const mini = useRef<HTMLDialogElement>(null)
  const lines = useCommerceCart(state => state.lines)
  const header = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const [layer, setLayer] = useState<Layer | null>(null)
  const [desktop, setDesktop] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const update = () => setDesktop(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const panel = dialog.current
    if (!layer || !panel) return
    const opener = trigger.current
    opener?.setAttribute('aria-expanded', 'true')
    document.body.classList.add('layer-open')
    if (desktop) panel.show()
    else panel.showModal()
    function dismiss(event: PointerEvent) {
      if (desktop && event.target instanceof Node && !panel?.contains(event.target) && !header.current?.contains(event.target)) setLayer(null)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setLayer(null)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
      opener?.setAttribute('aria-expanded', 'false')
      document.body.classList.remove('layer-open')
      if (panel.open) panel.close()
    }
  }, [layer, desktop])

  // The injected markup objects below are memoised: React rewrites innerHTML whenever the object identity changes, which
  // would discard the scripted header state (rail layout, aria-expanded, cart count) on every state update.
  useEffect(() => (header.current ? mountHeaderRail(header.current) : undefined), [])

  const cartCount = lines.reduce((sum, line) => sum + line.quantity, 0)
  useEffect(() => {
    const count = header.current?.querySelector('#cx-cart-trigger .count')
    if (count) count.textContent = String(cartCount)
  }, [cartCount])

  function activate(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return
    if (commerce && event.target.closest('#cx-cart-trigger')) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      setLayer(null)
      mini.current?.showModal()
      return
    }
    const button = event.target.closest<HTMLElement>('[data-search],[data-menu],[data-list]')
    if (!button) return
    if (button.dataset.list) {
      window.location.assign(catalogueHref(button.dataset.list))
      return
    }
    if (layer && button === trigger.current) {
      setLayer(null)
      return
    }
    trigger.current = button
    setLayer(button.hasAttribute('data-search')
      ? { kind: 'search', focusInput: event.detail === 0 || !window.matchMedia('(pointer: coarse)').matches }
      : { kind: 'menu', group: button.dataset.menu === 'all' ? taxonomy[0].id : button.dataset.menu ?? taxonomy[0].id })
  }

  const group = layer?.kind === 'menu' ? taxonomy.find(item => item.id === layer.group) : null
  const headerHtml = commerce ? fragments.header : fragments.header.replace(/<a\b[^>]*\bid="cx-cart-trigger"[^>]*>[\s\S]*?<\/a>/, '')
  const footerHtml = commerce ? fragments.footer : fragments.footer.replace(/<a\b[^>]*\bhref="\/gio-hang"[^>]*>[\s\S]*?<\/a>/, '')
  const headerMarkup = useMemo(() => ({ __html: headerHtml }), [headerHtml])
  const footerMarkup = useMemo(() => ({ __html: footerHtml }), [footerHtml])

  return (
    <>
      <div ref={header} style={{ display: 'contents' }} onClick={activate} dangerouslySetInnerHTML={headerMarkup} />
      <main id="site-content">{children}</main>
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={footerMarkup} />
      {commerce && <dialog ref={mini} id="cx-mini" className="cx-dialog" aria-labelledby="cx-mini-title">
        <div className="cx-dialog-head">
          <h2 id="cx-mini-title">Giỏ hàng nhanh</h2>
          <button type="button" id="cx-mini-close" aria-label="Đóng" onClick={() => mini.current?.close()}>×</button>
        </div>
        <div id="cx-mini-body">
          {lines.length ? lines.map(line => <div className="cx-mini-item" key={line.productId}>
            <div className="cx-thumb">{line.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- Existing catalogue media recorded by the cart.
              <img src={line.imageUrl} alt="" loading="lazy" decoding="async" />
            )}</div>
            <div><b>{line.name}</b><p className="cx-sku">{line.sku}</p></div><span>×{line.quantity}</span>
          </div>) : <p>Giỏ hàng trống</p>}
          <div className="cx-actions"><a href="/gio-hang" className="cta">Xem giỏ hàng</a></div>
        </div>
      </dialog>}
      <dialog ref={dialog} id="layer" aria-labelledby="panel-title"
        className={`${desktop ? 'dropdown-layer' : 'compact'}${layer?.kind === 'search' ? ' search-layer' : ''}`}
        onCancel={() => setLayer(null)}>
        <div className="panel-head">
          <h2 id="panel-title">{layer?.kind === 'search' ? 'Tìm sản phẩm' : 'Danh mục'}</h2>
          <button type="button" id="close" className="close" aria-label="Đóng" onClick={() => { setLayer(null); trigger.current?.focus() }}>×</button>
        </div>
        <div id="panel-body">
          {layer?.kind === 'search' && <SearchBox focusInput={layer.focusInput} />}
          {group && (
            <div className="panel-grid">
              <nav className="master" aria-label="Nhóm sản phẩm">
                <div className="master-list">{taxonomy.map(item => (
                  <button key={item.id} type="button" aria-pressed={item.id === group.id}
                    onClick={() => setLayer({ kind: 'menu', group: item.id })}>{item.label}</button>
                ))}</div>
              </nav>
              <section className="detail" aria-label={group.label}>
                <h3>{group.label}</h3>
                <a href={catalogueHref(group.id)}>Xem danh mục</a>
                <div className="types">{group.types.filter(item => item.id !== group.id).map(item => (
                  <a className="type-item" key={item.id} href={catalogueHref(item.id)}>{item.label}</a>
                ))}</div>
              </section>
            </div>
          )}
        </div>
      </dialog>
    </>
  )
}
