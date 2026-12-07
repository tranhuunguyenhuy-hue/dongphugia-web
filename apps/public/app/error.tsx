'use client'

import { PublicStatus } from '../src/design-v1/public-status'

export default function PublicError({ reset }: { error: Error; reset: () => void }) {
  return <PublicStatus title="Trang tạm thời không khả dụng">
    <button type="button" className="ed-cta" onClick={reset}>Thử lại</button>
  </PublicStatus>
}
