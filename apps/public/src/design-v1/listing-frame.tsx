'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DesignV1Styles } from './styles'

type Layout = 'sidebar' | 'drawer' | 'sheet'

export function ListingFrame({ title, navigation, filters, toolbar, children }: {
  title: string
  navigation?: ReactNode
  filters: ReactNode
  toolbar?: ReactNode
  children: ReactNode
}) {
  const root = useRef<HTMLElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const [layout, setLayout] = useState<Layout>('sidebar')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!root.current) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      setLayout(width >= 820 ? 'sidebar' : width >= 540 ? 'drawer' : 'sheet')
    })
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [])

  function close() {
    if (dialog.current?.open) dialog.current.close()
    setOpen(false)
    opener.current?.focus()
  }
  useEffect(() => {
    if (layout === 'sidebar' && dialog.current?.open) dialog.current.close()
  }, [layout])

  const panel = (
    <aside className="pl-filter" id="pl-filters" aria-label="Bộ lọc">
      <div className="ff-panel-head">
        <h2 id="ff-panel-title">Bộ lọc</h2>
        {layout !== 'sidebar' && <button type="button" className="pl-control ff-close" aria-label="Đóng bộ lọc" onClick={close}>×</button>}
      </div>
      <div id="pl-filter-inner" className="pl-filter-inner">{filters}</div>
    </aside>
  )
  return <section ref={root} id="pl" className="pl frame" data-ff-layout={layout} aria-labelledby="pl-heading">
    <DesignV1Styles page="listing" />
    {navigation}
    <h1 id="pl-heading">{title}</h1>
    <div className="pl-layout">
      {layout === 'sidebar' && <div id="ff-filter-home">{panel}</div>}
      <section aria-label="Kết quả sản phẩm">
        <div className="pl-toolbar">
          <div className="pl-toolbar-left">
            {layout !== 'sidebar' && <button ref={opener} type="button" className="pl-control pl-filter-toggle"
              aria-controls="ff-dialog" aria-expanded={open} onClick={() => { dialog.current?.showModal(); setOpen(true) }}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
              <span>Bộ lọc</span>
            </button>}
            {toolbar}
          </div>
        </div>
        {children}
      </section>
    </div>
    <dialog ref={dialog} id="ff-dialog" aria-labelledby="ff-panel-title" onClose={() => setOpen(false)}>
      {layout !== 'sidebar' && panel}
    </dialog>
  </section>
}
