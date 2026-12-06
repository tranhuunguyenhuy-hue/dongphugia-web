'use client'

import { useState, type KeyboardEvent, type ReactNode } from 'react'

export type PdpTab = { id: string; label: string; content: ReactNode }

export function PdpTabs({ tabs }: { tabs: PdpTab[] }) {
  const [selected, setSelected] = useState(tabs[0]?.id)
  if (!tabs.length) return null
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const length = tabs.length
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? length - 1
      : event.key === 'ArrowLeft' ? (index + length - 1) % length
      : event.key === 'ArrowRight' ? (index + 1) % length : null
    if (target === null) return
    event.preventDefault()
    setSelected(tabs[target].id)
    document.getElementById(`pdp-tab-${tabs[target].id}`)?.focus()
  }
  return (
    <section className="p-content-tabs" aria-label="Thông tin chi tiết sản phẩm">
      <div className="p-tabs" role="tablist" aria-label="Nội dung sản phẩm">
        {tabs.map((tab, index) => <button type="button" role="tab" key={tab.id} id={`pdp-tab-${tab.id}`}
          aria-controls={`pdp-panel-${tab.id}`} aria-selected={tab.id === selected} tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => setSelected(tab.id)} onKeyDown={event => navigate(event, index)}>{tab.label}</button>)}
      </div>
      <div className="p-content">
        {tabs.map(tab => <section key={tab.id} className="p-tab-panel" role="tabpanel" id={`pdp-panel-${tab.id}`}
          aria-labelledby={`pdp-tab-${tab.id}`} tabIndex={0} hidden={tab.id !== selected}>{tab.content}</section>)}
      </div>
    </section>
  )
}
