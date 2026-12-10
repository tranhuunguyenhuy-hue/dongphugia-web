import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, txn, type TxnOrder, type TxnRfq, type User } from './api'
import { ConfirmProvider, Toaster } from './ui'
import { TxnOrderPage, TxnRfqPage } from './Transactions'

const admin: User = { id: 1, email: 'a@example.test', name: 'A', role: 'admin', permissions: ['*'] }
const order = (over: Partial<TxnOrder> = {}): TxnOrder => ({
  code: 'DH-0123456789', status: 'new', version: 3, origin: 'retail', revision: 1, merchandiseVnd: 1_000_000, voucherVnd: 0, discountVnd: 0, netVnd: 1_000_000, fees: { state: 'pending' }, payableVnd: null, payment: 'not_requested', fulfilment: 'not_started',
  lines: [{ sku: '1001', code: 'X1', name: 'Bồn cầu', brand: 'TOTO', qty: 1, unitSellingVnd: 1_000_000 }], contact: { name: 'Nguyen A', phone: '0912345678' }, payments: [], fulfilments: [], requests: [], staffHistory: [], createdAt: '2026-12-09T01:00:00Z', updatedAt: '2026-12-09T01:00:00Z', ...over,
})
const rfq = (over: Partial<TxnRfq> = {}): TxnRfq => ({ code: 'BG-0123456789', status: 'new', version: 2, contact: { name: 'Nguyen A', phone: '0912345678' }, lines: [{ sku: '1004', code: 'N1', name: 'Chậu', qty: 2 }], versions: [], offer: 'none', history: [], createdAt: '2026-12-09T01:00:00Z', ...over })
afterEach(() => vi.restoreAllMocks())
const mount = (el: React.ReactElement) => render(<ConfirmProvider>{el}<Toaster /></ConfirmProvider>)

describe('transactions (dpg_txn) Admin screens', () => {
  it('confirms fees with the loaded version, shows its own busy state, ignores a second click, and reloads after the committed answer', async () => {
    let release: (v: unknown) => void = () => undefined
    const get = vi.spyOn(txn, 'order').mockResolvedValueOnce(order()).mockResolvedValue(order({ version: 4, fees: { state: 'confirmed', vnd: 200_000 }, payableVnd: 1_200_000 }))
    const act = vi.spyOn(txn, 'orderAction').mockImplementation(() => new Promise((r) => { release = r }))
    mount(<TxnOrderPage code="DH-0123456789" user={admin} go={vi.fn()} />)
    await screen.findAllByText(/Chờ xác nhận phí/, { selector: 'dd' })
    fireEvent.change(screen.getByLabelText('Phí lắp đặt, vận chuyển (đ)'), { target: { value: '200000' } })
    const button = screen.getByRole('button', { name: 'Xác nhận phí' })
    fireEvent.click(button)
    expect(screen.getByRole('button', { name: 'Xác nhận phí' })).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phí' })); fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu xử lý' }))
    expect(act).toHaveBeenCalledTimes(1)
    expect(act).toHaveBeenCalledWith('DH-0123456789', 'fees', { feesVnd: 200000, expected_version: 3 })
    release({ version: 4 })
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    await screen.findByText(/1\.200\.000/, { selector: 'dd' })
  })
  it('a lost connection is UNKNOWN: state is reloaded, nothing is resent, the message says so', async () => {
    const get = vi.spyOn(txn, 'order').mockResolvedValue(order())
    const act = vi.spyOn(txn, 'orderAction').mockRejectedValue(new TypeError('network'))
    mount(<TxnOrderPage code="DH-0123456789" user={admin} go={vi.fn()} />)
    await screen.findByRole('button', { name: 'Bắt đầu xử lý' })
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu xử lý' }))
    await screen.findByText(/Chưa rõ kết quả/)
    expect(act).toHaveBeenCalledTimes(1); expect(get.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
  it('a version conflict reloads and asks the person to check before retrying', async () => {
    vi.spyOn(txn, 'order').mockResolvedValue(order())
    vi.spyOn(txn, 'orderAction').mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT'))
    mount(<TxnOrderPage code="DH-0123456789" user={admin} go={vi.fn()} />)
    await screen.findByRole('button', { name: 'Bắt đầu xử lý' }); fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu xử lý' }))
    await screen.findByText(/vừa được người khác cập nhật/)
  })
  it('issues a quote version with explicit server-validated numbers and the RFQ version it loaded', async () => {
    vi.spyOn(txn, 'rfq').mockResolvedValue(rfq())
    const issue = vi.spyOn(txn, 'issueVersion').mockResolvedValue({ version: 1, rfqVersion: 3 })
    mount(<TxnRfqPage code="BG-0123456789" user={admin} go={vi.fn()} />)
    await screen.findByText(/Phát hành báo giá mới/)
    const publish = screen.getByRole('button', { name: 'Phát hành báo giá' })
    expect(publish).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Đơn giá (đ)'), { target: { value: '3500000' } })
    fireEvent.change(screen.getByLabelText('Điều khoản'), { target: { value: 'Hiệu lực theo thỏa thuận' } })
    expect(publish).toBeDisabled()
    const expires = '2099-01-01T12:00'
    fireEvent.change(screen.getByLabelText('Hết hạn lúc (bắt buộc)'), { target: { value: expires } })
    fireEvent.click(publish)
    await waitFor(() => expect(issue).toHaveBeenCalledTimes(1))
    expect(issue).toHaveBeenCalledWith('BG-0123456789', { lines: [{ sku: '1004', qty: 2, unitVnd: 3500000 }], discountVnd: 0, fees: { state: 'none' }, expiresAt: new Date(expires).toISOString(), terms: 'Hiệu lực theo thỏa thuận', expected_version: 2 })
  })
  it('a read-only role sees no action controls', async () => {
    vi.spyOn(txn, 'order').mockResolvedValue(order())
    mount(<TxnOrderPage code="DH-0123456789" user={{ ...admin, role: 'sale', permissions: ['orders:read'] }} go={vi.fn()} />)
    await screen.findAllByText(/Chờ xác nhận phí/, { selector: 'dd' })
    expect(screen.queryByRole('button', { name: 'Xác nhận phí' })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Huỷ đơn' })).not.toBeInTheDocument()
  })
})
