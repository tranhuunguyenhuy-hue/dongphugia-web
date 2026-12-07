// Port of the approved Design Lab header group rail (commerce-shared/header.js, design a1db4ad6): paged
// layout of the 10 product groups, measured slot width and the next-page control.
export function mountHeaderRail(scope: HTMLElement): () => void {
  const rail = scope.querySelector<HTMLElement>('#uh-group-rail')
  const root = rail?.closest<HTMLElement>('.uh-nav')
  const next = root?.querySelector<HTMLButtonElement>('[data-uh-step="1"]')
  if (!rail || !root || !next) return () => {}
  const entries = Array.from(rail.querySelectorAll<HTMLElement>('.uh-entry'))
  let count = 0
  let lastWidth = 0
  const motion = (): ScrollBehavior => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
  const maxScroll = () => Math.max(0, rail.scrollWidth - rail.clientWidth)
  const sync = () => {
    const max = maxScroll()
    next.disabled = max <= 1
    root.dataset.overflow = String(max > 1)
    root.dataset.railPrev = String(rail.scrollLeft > 1)
    root.dataset.railNext = String(max > 1)
  }
  const layout = () => {
    const width = rail.clientWidth
    if (!width) return
    const oldPage = count && lastWidth ? Math.round(rail.scrollLeft / lastWidth) : 0
    const oldIndex = oldPage * (count || 1)
    rail.classList.add('uh-measuring')
    const need = Math.max(44, ...entries.map(entry => Math.ceil((entry.querySelector('.uh-label')?.getBoundingClientRect().width ?? 0) + 16)))
    rail.classList.remove('uh-measuring')
    const visible = Math.max(1, Math.min(5, Math.floor(width / need)))
    if (visible !== count || width !== lastWidth) {
      count = visible
      lastWidth = width
      rail.style.setProperty('--uh-slot', 100 / visible + '%')
      rail.style.setProperty('--uh-tail', ((visible - entries.length % visible) % visible) * 100 / visible + '%')
      entries.forEach((entry, index) => {
        if (index % visible === 0) entry.setAttribute('data-uh-page', '')
        else entry.removeAttribute('data-uh-page')
      })
      rail.scrollTo({ left: Math.min(maxScroll(), Math.floor(oldIndex / visible) * width), behavior: 'instant' })
    }
    sync()
  }
  const step = (direction: 1 | -1) => {
    const width = rail.clientWidth
    const max = maxScroll()
    if (!width || max <= 1) return
    const position = Math.max(0, Math.min(max, rail.scrollLeft))
    const target = direction > 0
      ? position >= max - 2 ? 0 : Math.min(max, (Math.floor((position + 2) / width) + 1) * width)
      : position <= 2 ? max : Math.max(0, (Math.ceil((position - 2) / width) - 1) * width)
    rail.scrollTo({ left: target, behavior: (target === 0 && direction > 0) || (target === max && direction < 0) ? 'instant' : motion() })
  }
  const onNext = () => step(1)
  const onKey = (event: KeyboardEvent) => {
    if (event.target !== rail) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      rail.scrollTo({ left: event.key === 'Home' ? 0 : maxScroll(), behavior: motion() })
    }
  }
  const onFocus = (event: FocusEvent) => {
    const label = (event.target as Element | null)?.closest('.group-label')
    if (!label) return
    const box = rail.getBoundingClientRect()
    const item = label.getBoundingClientRect()
    if (item.left < box.left || item.right > box.right) {
      const index = entries.indexOf(label.closest('.uh-entry') as HTMLElement)
      rail.scrollTo({ left: Math.min(maxScroll(), Math.floor(index / Math.max(1, count)) * rail.clientWidth), behavior: 'instant' })
    }
  }
  next.addEventListener('click', onNext)
  rail.addEventListener('scroll', sync, { passive: true })
  rail.addEventListener('keydown', onKey)
  rail.addEventListener('focusin', onFocus)
  const observer = 'ResizeObserver' in window ? new ResizeObserver(layout) : null
  observer?.observe(rail)
  window.addEventListener('resize', layout, { passive: true })
  void document.fonts?.ready.then(layout)
  const frame = requestAnimationFrame(layout)
  return () => {
    next.removeEventListener('click', onNext)
    rail.removeEventListener('scroll', sync)
    rail.removeEventListener('keydown', onKey)
    rail.removeEventListener('focusin', onFocus)
    observer?.disconnect()
    window.removeEventListener('resize', layout)
    cancelAnimationFrame(frame)
  }
}
