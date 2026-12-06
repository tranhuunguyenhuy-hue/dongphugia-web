import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, UPLOAD_CHUNK, catalogue, toBase64, type CatSummary, type User } from './api'
import { CataloguePage } from './Catalogue'
import { ConfirmProvider, Toaster } from './ui'
import { buildNav } from './Shell'

const admin: User = { id: 1, email: 'a@example.test', name: 'A', role: 'admin', permissions: ['*'] }
const sale: User = { id: 2, email: 's@example.test', name: 'S', role: 'sale', permissions: ['orders:read_assigned'] }
const reader: User = { id: 3, email: 'r@example.test', name: 'R', role: 'sale_manager', permissions: ['catalogue:read'] }
const summary = (over: Partial<CatSummary> = {}): CatSummary => ({
  readiness: [{ brand: 'TOTO', grp: 'T01', skus: 10, ready_skus: 8, cards: 9, ready_cards: 7 }, { brand: 'INAX', grp: 'T01', skus: 5, ready_skus: 5, cards: 5, ready_cards: 5 }],
  eligibility: { can_list: 13, can_buy: 9, can_quote: 13, can_index: 13, via_exception: 1, identity_blocked: 2 }, exceptions: [{ kind: 'ambiguous_code', state: 'open', n: 3 }],
  prices: [{ status: 'valid', n: 11 }, { status: 'invalidated', n: 1 }], media: [], batches: [{ id: 7, label: 'media selection', state: 'applied', created_at: '2026-12-02T06:00:00Z', changes: 40 }, { id: 6, label: 'legacy merge', state: 'applied', created_at: '2026-12-02T05:00:00Z', changes: 90 }],
  eligibility_exceptions: { active: 1, revoked: 0 }, uploads: [], ...over })
const page = (u: User) => render(<ConfirmProvider><CataloguePage user={u} /><Toaster /></ConfirmProvider>)
beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    media, matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  })))
  vi.spyOn(catalogue, 'summary').mockResolvedValue(summary())
  vi.spyOn(catalogue, 'exceptions').mockResolvedValue({ items: [{ id: 4, kind: 'ambiguous_code', subject: 'INAX:AL-2094V(EC/FC)', detail: {}, revision: '123', state: 'open' }], total: 1, page: 1, limit: 50 })
  vi.spyOn(catalogue, 'eligibility').mockResolvedValue([])
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('catalogue page (Admin SPA, Project CA)', () => {
  it('shows the readiness summary, the latest batches and the open exceptions', async () => {
    page(admin)
    expect(await screen.findByText('14')).toBeInTheDocument() // 9 + 5 cards
    expect(screen.getByText(/12 thẻ đủ điều kiện/)).toBeInTheDocument()
    expect(screen.getByText('INAX:AL-2094V(EC/FC)')).toBeInTheDocument()
    expect(screen.getByText('#7')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Hoàn tác lượt này' })).toHaveLength(1) // only the latest applied batch can be rolled back
  })

  it('a reader sees everything but no write control', async () => {
    page(reader)
    await screen.findByText('INAX:AL-2094V(EC/FC)')
    expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hoàn tác lượt này' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ghi nhận ngoại lệ' })).not.toBeInTheDocument()
  })

  it('uploads the bundle in base64 chunks of a whole number of quanta and shows the upload id; the heavy steps are not run from the page', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('11111111-2222-4333-8444-555555555555')
    const bytes = new Uint8Array(500_000).map((_, i) => (i * 31) % 251) // 666,668 base64 characters -> 2 chunks
    const file = new File([bytes], 'ca-import-bundle.json.gz', { type: 'application/gzip' })
    const up = vi.spyOn(catalogue, 'uploadChunk').mockResolvedValue({ received: 1, total: 2 })
    const run = vi.spyOn(catalogue, 'run')
    page(admin)
    await screen.findByText('#7')
    expect(screen.queryByRole('button', { name: 'Chạy các bước nhập' })).not.toBeInTheDocument() // retired: the Edge Function cannot run the heavy stages (CPU limit)
    fireEvent.change(screen.getByLabelText('Tệp dữ liệu nhập'), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }))
    await waitFor(() => expect(up).toHaveBeenCalledTimes(2))
    const b64 = toBase64(bytes)
    expect(up.mock.calls[0][0]).toEqual({ upload_id: '11111111-2222-4333-8444-555555555555', seq: 0, total: 2, payload: b64.slice(0, UPLOAD_CHUNK) })
    expect(up.mock.calls[0][0].payload.length % 4).toBe(0)
    expect(up.mock.calls[1][0].payload).toBe(b64.slice(UPLOAD_CHUNK))
    expect(await screen.findByText('11111111-2222-4333-8444-555555555555')).toBeInTheDocument()
    expect(run).not.toHaveBeenCalled()
  })

  it('shows the sha256 of the uploaded file (standard test vector for "abc") so the engineering import can pin it', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('22222222-3333-4444-8555-666666666666')
    vi.spyOn(catalogue, 'uploadChunk').mockResolvedValue({ received: 1, total: 1 })
    page(admin)
    await screen.findByText('#7')
    fireEvent.change(screen.getByLabelText('Tệp dữ liệu nhập'), { target: { files: [new File([new TextEncoder().encode('abc')], 'abc.gz')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }))
    expect(await screen.findByText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')).toBeInTheDocument()
    expect(screen.getByText('22222222-3333-4444-8555-666666666666')).toBeInTheDocument()
  })

  it('lists the uploads waiting for the engineering import and stops on an upload error with the reason', async () => {
    vi.spyOn(catalogue, 'summary').mockResolvedValue(summary({ uploads: [{ upload_id: 'cb7fa4fe-9bff-4482-aed6-0354ec54e846', chunks: 4, total: 4, started: '2026-12-02T11:13:04Z' }] }))
    vi.spyOn(catalogue, 'uploadChunk').mockRejectedValue(new ApiError(409, 'UPLOAD_INCOMPLETE'))
    page(admin)
    expect(await screen.findByText('cb7fa4fe-9bff-4482-aed6-0354ec54e846')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tệp dữ liệu nhập'), { target: { files: [new File([new Uint8Array(10)], 'b.gz')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('chưa đủ các phần')
  })

  it('rolls back only the latest batch after a destructive confirmation', async () => {
    const rb = vi.spyOn(catalogue, 'rollback').mockResolvedValue({ batch_id: 7, state: 'rolled_back' })
    page(admin)
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác lượt này' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác' }))
    await waitFor(() => expect(rb).toHaveBeenCalledWith(7))
  })

  it('records a controlled exception only with a reason, an https evidence link and a permit; the identity block is explained', async () => {
    const create = vi.spyOn(catalogue, 'createEligibility').mockRejectedValueOnce(new ApiError(409, 'IDENTITY_BLOCKED')).mockResolvedValue({ id: 1, sku_id: 5, mfr_code: 'X', permits: ['list', 'quote'], reviewer: 'a', reason: 'r', evidence_url: 'https://e', status: 'active', created_at: '2026-12-02T00:00:00Z' })
    page(admin)
    await screen.findByText('#7')
    const submit = screen.getByRole('button', { name: 'Ghi nhận ngoại lệ' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Mã sku'), { target: { value: '5x' } })
    fireEvent.change(screen.getByLabelText('Lý do'), { target: { value: 'kiểm soát thử nghiệm' } })
    fireEvent.change(screen.getByLabelText('Đường dẫn bằng chứng'), { target: { value: 'http://insecure.example' } })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Đường dẫn bằng chứng'), { target: { value: 'https://example.invalid/evidence' } })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    await waitFor(() => expect(create).toHaveBeenCalledWith({ sku_id: 5, permits: ['list', 'quote'], reason: 'kiểm soát thử nghiệm', evidence_url: 'https://example.invalid/evidence' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('xung đột định danh')
  })

  it('the navigation entry exists only for users who can read the catalogue', () => {
    expect(buildNav(admin, []).business.map((i) => i.to)).toContain('/catalogue')
    expect(buildNav(reader, []).business.map((i) => i.to)).toContain('/catalogue')
    expect(buildNav(sale, []).business.map((i) => i.to)).not.toContain('/catalogue')
  })
})
