'use client'

import { useEffect, useRef, useState } from 'react'
import { DesignV1Styles } from './styles'

type GalleryProps = {
  mainImageUrl?: string | null
  additionalImages?: { image_url: string; alt_text?: string | null }[]
  productName: string
  embedded?: boolean
}

function usableImage(source: string | null | undefined): source is string {
  return Boolean(source && !source.includes('/images/original.jpg') && !source.endsWith('.gif'))
}

export function ProductImageGallery({ mainImageUrl, additionalImages = [], productName, embedded = false }: GalleryProps) {
  const [selection, setSelection] = useState<string>()
  const [preview, setPreview] = useState<string>()
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const dialog = useRef<HTMLDialogElement>(null)
  const touchStart = useRef<number>(null)
  const images = [...new Set([preview, mainImageUrl, ...additionalImages.map(image => image.image_url)].filter(usableImage))]
    .filter(image => !failed.has(image))
  const active = selection && images.includes(selection) ? selection : images[0]

  const move = (direction: number) => {
    const next = images.indexOf(active) + direction
    if (images[next]) setSelection(images[next])
  }

  useEffect(() => {
    function previewVariant(event: Event) {
      const image = (event as CustomEvent<{ imageUrl?: string }>).detail?.imageUrl
      if (usableImage(image)) {
        setPreview(image)
        setSelection(image)
      }
    }
    window.addEventListener('product-variant-preview', previewVariant)
    return () => window.removeEventListener('product-variant-preview', previewVariant)
  }, [])

  const image = (source: string, alt: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- Keep the verified public media URL.
    <img src={source} alt={alt} decoding="async" onError={() => setFailed(previous => new Set([...previous, source]))} />
  )
  const gallery = (
    <div className="p-gallery">
      {active ? (
        <button type="button" className="p-hero" aria-label="Phóng to ảnh sản phẩm"
          onClick={() => dialog.current?.showModal()}
          onTouchStart={event => { touchStart.current = event.changedTouches[0].clientX }}
          onTouchEnd={event => {
            if (touchStart.current === null) return
            const distance = touchStart.current - event.changedTouches[0].clientX
            if (Math.abs(distance) >= 50) move(distance > 0 ? 1 : -1)
            touchStart.current = null
          }}>
          {image(active, productName)}
        </button>
      ) : <div className="p-hero"><p>Chưa có ảnh</p></div>}
      {images.length > 1 && (
        <div className="p-thumbs" aria-label="Ảnh sản phẩm">
          {images.map((source, index) => (
            <button key={source} type="button" aria-pressed={source === active}
              aria-label={`Ảnh ${index + 1}`} onClick={() => setSelection(source)}>{image(source, '')}</button>
          ))}
        </div>
      )}
      <dialog ref={dialog} id="pdp-modal" aria-labelledby="pdp-modal-title">
        <button type="button" className="p-close" id="pdp-close" aria-label="Đóng"
          onClick={() => dialog.current?.close()}>×</button>
        <h2 id="pdp-modal-title">{productName}</h2>
        <div id="pdp-modal-body">{active && image(active, productName)}</div>
        {images.length > 1 && (
          <div className="p-actions">
            <button type="button" onClick={() => move(-1)} disabled={active === images[0]}>Ảnh trước</button>
            <button type="button" onClick={() => move(1)} disabled={active === images.at(-1)}>Ảnh sau</button>
          </div>
        )}
      </dialog>
    </div>
  )
  return embedded ? gallery : <div id="pdp"><DesignV1Styles page="pdp" />{gallery}</div>
}
