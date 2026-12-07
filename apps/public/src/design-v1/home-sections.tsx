'use client'

import { useMemo, useRef, type MouseEvent } from 'react'
import fragments from './shell-fragments.json'

export function HomeSections({ section }: { section: 'top' | 'assurance' }) {
  const host = useRef<HTMLDivElement>(null)

  function activate(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest('button')
    if (!button || !host.current) return

    if (button.dataset.hpScroll === 'hp-categories') {
      const rail = host.current.querySelector('#hp-categories')
      if (rail) rail.scrollBy({ left: Number(button.dataset.dir) * rail.clientWidth, behavior: 'auto' })
      return
    }

    const hero = host.current.querySelector('#hp-hero')
    if (hero && hero.contains(button)) {
      const slides = Array.from(hero.querySelectorAll('.hp-slide'))
      const controls = Array.from(hero.querySelectorAll('[data-slide]'))
      const index = slides.findIndex(slide => slide.classList.contains('is-active'))
      const target = button.dataset.slide !== undefined ? Number(button.dataset.slide)
        : button.hasAttribute('data-hero-next') ? index + 1 : index - 1
      const next = (target + slides.length) % slides.length
      slides.forEach((slide, position) => {
        slide.classList.toggle('is-active', position === next)
        slide.setAttribute('aria-hidden', String(position !== next))
        controls[position]?.setAttribute('aria-current', String(position === next))
      })
      return
    }

    if (!button.classList.contains('as-trigger')) return
    const assurance = host.current.querySelector('#hp-assurance')
    if (!assurance) return
    const controls = Array.from(assurance.querySelectorAll('.as-trigger'))
    const selected = controls.indexOf(button)
    if (selected < 0) return
    assurance.setAttribute('data-active', String(selected))
    assurance.querySelector('.as-media')?.setAttribute('data-visible', String(selected))
    controls.forEach((control, position) => {
      const active = position === selected
      control.setAttribute('aria-expanded', String(active))
      control.setAttribute('aria-disabled', String(active))
      const panel = document.getElementById(control.getAttribute('aria-controls') ?? '')
      if (panel) panel.hidden = !active
    })
    assurance.querySelectorAll<HTMLElement>('.as-slide').forEach((slide, position) => {
      const active = position === selected
      slide.classList.toggle('is-visible', active)
      slide.setAttribute('aria-hidden', String(!active))
      if (active && slide.dataset.photo && !slide.querySelector('img')) {
        const photo = new Image()
        photo.alt = ''
        photo.referrerPolicy = 'no-referrer'
        photo.src = slide.dataset.photo
        slide.appendChild(photo)
      }
    })
  }

  // Stable identity: React rewrites innerHTML (discarding scripted DOM state) when the object changes.
  const markup = useMemo(() => {
    const hero = fragments.homeHero.replace(/<button\b[^>]*data-hero-pause[^>]*>[\s\S]*?<\/button>/, '')
    return { __html: section === 'top' ? hero + fragments.homeCategories : fragments.homeAssurance }
  }, [section])
  return <div ref={host} style={{ display: 'contents' }} onClick={activate} dangerouslySetInnerHTML={markup} />
}
