'use client'

import { useState, type ReactNode } from 'react'

/** Approved Listing filter section (`.ff-facet.ff-accordion`, design a1db4ad6): toggle button, summary and collapsible body. */
export function FilterSection({ id, label, summary, defaultOpen = false, children }: {
  id: string
  label: string
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const base = `ff-section-${id}`
  return (
    <section className="ff-facet ff-accordion" aria-labelledby={`${base}-toggle`}>
      <button type="button" className="ff-section-toggle" id={`${base}-toggle`} aria-expanded={open} aria-controls={`${base}-body`}
        onClick={() => setOpen(value => !value)}>
        <span className="ff-section-label">{label}</span>
        {summary ? <span className="ff-section-summary">{summary}</span> : null}
        <svg className="ff-section-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="ff-section-body" id={`${base}-body`} role="group" aria-labelledby={`${base}-toggle`} hidden={!open}>{children}</div>
    </section>
  )
}
