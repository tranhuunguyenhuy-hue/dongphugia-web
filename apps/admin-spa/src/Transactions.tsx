// #704 transaction operations on the NEW dpg_txn schema (not the v1 inbox): orders (fees, payment instruction/record, fulfilment, status, note, change requests),
// RFQs (quote versions, withdraw, external acceptance, negotiation notes). Staff act only through reviewed server functions; nothing here computes a price the server does not
// re-validate. Every action shows its own busy state on the button that started it, ignores a second click while busy, and treats a lost connection as UNKNOWN (state is reloaded, never auto-resent).
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, can, errorText, txn, type TxnChange, type TxnFees, type TxnLine, type TxnOrder, type TxnOrderRow, type TxnRfq, type TxnRfqRow, type User } from './api'
import { Alert, CTA, EmptyState, NativeSelect, PageHeader, SkeletonRows, money, toast, useConfirm } from './ui'

const BASE = '/admin-next'
type Go = (to: string) => void
const STATUS: Record<string, string> = { new: 'Mới', processing: 'Đang xử lý', done: 'Hoàn tất', cancelled: 'Đã huỷ' }
const FEES: Record<string, string> = { pending: 'Chờ xác nhận phí', confirmed: 'Đã xác nhận phí', none: 'Không có phí' }
const PAY: Record<string, string> = { not_requested: 'Chưa yêu cầu thanh toán', awaiting: 'Chờ thanh toán', recorded: 'Đã ghi nhận thanh toán' }
const FUL: Record<string, string> = { not_started: 'Chưa thực hiện', in_progress: 'Đang thực hiện', completed: 'Hoàn tất thực hiện' }
const VSTATE: Record<string, string> = { issued: 'Đang hiệu lực', expired: 'Hết hạn', replaced: 'Đã thay thế', withdrawn: 'Đã thu hồi', declined: 'Khách từ chối', accepted: 'Khách chấp nhận' }
const CHG: Record<string, string> = { requested: 'Chờ xử lý', rejected: 'Đã từ chối', cancel_accepted: 'Đã chấp nhận hủy', proposed: 'Đã đề xuất, chờ khách', consented: 'Khách đồng ý', declined: 'Khách từ chối' }
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('vi-VN') : '—')
const tone = (s: string) => (s === 'new' ? 'default' : s === 'processing' ? 'secondary' : s === 'done' ? 'outline' : 'destructive') as 'default' | 'secondary' | 'outline' | 'destructive'
const PAGE = 25

function Link({ go, to, children }: { go: Go; to: string; children: ReactNode }) {
  return <a className="font-mono text-brand hover:underline" href={BASE + to} onClick={(e) => { e.preventDefault(); e.stopPropagation(); go(to) }}>{children}</a>
}
/** One staff action at a time: the starting button shows its own spinner, other actions are disabled, success shows only after the committed answer, a lost connection is UNKNOWN. */
function useRun(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(''), [error, setError] = useState('')
  const run = async (id: string, work: () => Promise<unknown>, ok: string) => {
    if (busy) return
    setBusy(id); setError('')
    try { await work(); await reload(); toast.success(ok) }
    catch (e) {
      if (e instanceof ApiError) { if (e.code === 'VERSION_CONFLICT') { await reload().catch(() => undefined); setError('Bản ghi vừa được người khác cập nhật. Đã tải lại — vui lòng kiểm tra rồi thử lại.') } else setError(errorText(e)) }
      else { await reload().catch(() => undefined); setError('Chưa rõ kết quả (mất kết nối). Đã tải lại trạng thái hiện tại — hãy kiểm tra trước khi thực hiện lại.') }
    } finally { setBusy('') }
  }
  return { busy, error, run }
}
function Act({ id, busy, onClick, children, variant = 'default', disabled }: { id: string; busy: string; onClick: () => void; children: ReactNode; variant?: 'default' | 'outline' | 'destructive'; disabled?: boolean }) {
  return <Button type="button" variant={variant} className={variant === 'default' ? CTA : undefined} aria-busy={busy === id} disabled={!!busy || disabled} onClick={onClick}>{busy === id && <Loader2 className="animate-spin" />}{children}</Button>
}
const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="grid gap-1 text-sm">{label}{children}</label>
const Lines = ({ lines, price }: { lines: TxnLine[]; price?: 'unitSellingVnd' | 'unitVnd' }) => (
  <Table><TableHeader><TableRow><TableHead>SKU</TableHead><TableHead>Tên</TableHead><TableHead className="text-right">SL</TableHead>{price && <TableHead className="text-right">Đơn giá</TableHead>}</TableRow></TableHeader>
    <TableBody>{lines.map((l) => <TableRow key={l.sku}><TableCell className="font-mono text-xs">{l.code ?? l.sku}</TableCell><TableCell>{l.name}{l.brand ? <span className="text-muted-foreground"> · {l.brand}</span> : null}</TableCell><TableCell className="text-right tabular-nums">{l.qty}</TableCell>{price && <TableCell className="text-right tabular-nums">{money(l[price])}</TableCell>}</TableRow>)}</TableBody></Table>
)
const num = (v: string) => (v.trim() === '' || !/^[0-9]+$/.test(v.trim()) ? NaN : Number(v.trim()))

// ------------------------------------------------------------------------------------------------ lists
export function TxnList({ kind, go }: { kind: 'orders' | 'rfqs'; go: Go }) {
  const [status, setStatus] = useState(''), [page, setPage] = useState(1), [error, setError] = useState('')
  const key = `${kind}|${status}|${page}`
  const [loaded, setLoaded] = useState<{ key: string; orders?: { items: TxnOrderRow[]; total: number }; rfqs?: { items: TxnRfqRow[]; total: number } } | null>(null)
  useEffect(() => {
    let live = true
    const p = { ...(status ? { status } : {}), page, limit: PAGE }
    const job = kind === 'orders' ? txn.orders(p).then((d) => live && setLoaded({ key, orders: d })) : txn.rfqs(p).then((d) => live && setLoaded({ key, rfqs: d }))
    job.then(() => live && setError('')).catch((e) => live && setError(errorText(e)))
    return () => { live = false }
  }, [kind, status, page, key])
  const fresh = loaded?.key === key ? loaded : null, orders = fresh?.orders ?? null, rfqs = fresh?.rfqs ?? null
  const total = (kind === 'orders' ? orders?.total : rfqs?.total) ?? 0, pages = Math.max(1, Math.ceil(total / PAGE))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title="Giao dịch (hệ thống mới)" description="Đơn hàng và yêu cầu báo giá trong hệ thống giao dịch mới: xác nhận phí, báo giá, thanh toán, thực hiện, đổi/hủy." />
      {error && <Alert>{error}</Alert>}
      <Tabs value={kind} onValueChange={(v) => { setPage(1); setStatus(''); go(v === 'orders' ? '/txn' : '/txn/rfqs') }}><TabsList><TabsTrigger value="orders">Đơn hàng</TabsTrigger><TabsTrigger value="rfqs">Yêu cầu báo giá</TabsTrigger></TabsList></Tabs>
      <div className="max-w-xs"><NativeSelect aria-label="Lọc theo trạng thái" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="">Tất cả trạng thái</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></div>
      <Card className="py-0"><CardContent className="p-0">
        {(kind === 'orders' ? !orders : !rfqs) ? <SkeletonRows rows={6} cols={6} /> : total === 0 ? <EmptyState title="Chưa có dữ liệu" hint="Khi khách gửi từ website, dữ liệu xuất hiện tại đây." /> : kind === 'orders' ? (
          <Table><TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Khách hàng</TableHead><TableHead>Điện thoại</TableHead><TableHead className="text-right">Tạm tính</TableHead><TableHead>Phí</TableHead><TableHead>Thanh toán</TableHead><TableHead>Yêu cầu đổi/hủy</TableHead><TableHead>Trạng thái</TableHead><TableHead>Gửi lúc</TableHead></TableRow></TableHeader>
            <TableBody>{orders!.items.map((r) => <TableRow key={r.code} className="cursor-pointer" onClick={() => go(`/txn/orders/${r.code}`)}><TableCell><Link go={go} to={`/txn/orders/${r.code}`}>{r.code}</Link>{r.origin === 'quote' && <Badge variant="outline" className="ml-2">từ báo giá</Badge>}</TableCell><TableCell>{r.customerName}</TableCell><TableCell>{r.customerPhone}</TableCell><TableCell className="text-right tabular-nums">{money(r.netVnd)}</TableCell><TableCell>{FEES[r.fees] ?? r.fees}</TableCell><TableCell>{PAY[r.payment] ?? r.payment}</TableCell><TableCell>{r.openChangeRequests ? <Badge>{r.openChangeRequests} đang chờ</Badge> : '—'}</TableCell><TableCell><Badge variant={tone(r.status)}>{STATUS[r.status]}</Badge></TableCell><TableCell className="text-muted-foreground">{when(r.createdAt)}</TableCell></TableRow>)}</TableBody></Table>
        ) : (
          <Table><TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Khách hàng</TableHead><TableHead>Điện thoại</TableHead><TableHead>Sản phẩm</TableHead><TableHead>Trạng thái</TableHead><TableHead>Gửi lúc</TableHead></TableRow></TableHeader>
            <TableBody>{rfqs!.items.map((r) => <TableRow key={r.code} className="cursor-pointer" onClick={() => go(`/txn/rfqs/${r.code}`)}><TableCell><Link go={go} to={`/txn/rfqs/${r.code}`}>{r.code}</Link></TableCell><TableCell>{r.customerName}</TableCell><TableCell>{r.customerPhone}</TableCell><TableCell>{r.lineCount}</TableCell><TableCell><Badge variant={tone(r.status)}>{STATUS[r.status]}</Badge></TableCell><TableCell className="text-muted-foreground">{when(r.createdAt)}</TableCell></TableRow>)}</TableBody></Table>
        )}
        <div className="flex items-center justify-between gap-2 border-t p-3 text-sm"><span className="text-muted-foreground">{total} bản ghi</span><div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</Button><span className="tabular-nums text-muted-foreground">Trang {page}/{pages}</span><Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</Button></div></div>
      </CardContent></Card>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ order
function ProposalEditor({ order, change, busy, onSubmit }: { order: TxnOrder; change: TxnChange; busy: string; onSubmit: (body: Record<string, unknown>) => void }) {
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(order.lines.map((l) => [l.sku, String(l.unitSellingVnd ?? '')])))
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(order.lines.map((l) => [l.sku, String(l.qty)])))
  const [fees, setFees] = useState<TxnFees['state']>(order.fees.state), [feeVnd, setFeeVnd] = useState(String(order.fees.vnd ?? '')), [reason, setReason] = useState('')
  const lines = order.lines.map((l) => ({ sku: l.sku, qty: num(qty[l.sku]), unitSellingVnd: num(prices[l.sku]) }))
  const valid = lines.every((l) => l.qty >= 1 && l.qty <= 99 && l.unitSellingVnd >= 1) && (fees !== 'confirmed' || num(feeVnd) >= 0)
  return (
    <div className="grid gap-2 rounded-md border p-3" data-proposal={change.ref}>
      <b className="text-sm">Đề xuất điều chỉnh (khách phải đồng ý đúng đề xuất này)</b>
      {order.lines.map((l) => <div key={l.sku} className="grid grid-cols-[minmax(0,1fr)_5rem_9rem] items-end gap-2"><span className="truncate text-sm">{l.code ?? l.sku} · {l.name}</span>
        <Field label="SL"><Input inputMode="numeric" value={qty[l.sku]} onChange={(e) => setQty({ ...qty, [l.sku]: e.target.value })} /></Field><Field label="Đơn giá (đ)"><Input inputMode="numeric" value={prices[l.sku]} onChange={(e) => setPrices({ ...prices, [l.sku]: e.target.value })} /></Field></div>)}
      <div className="grid grid-cols-2 gap-2"><Field label="Phí lắp đặt, vận chuyển"><NativeSelect value={fees} onChange={(e) => setFees(e.target.value as TxnFees['state'])}><option value="none">Không có phí</option><option value="pending">Chờ xác nhận</option><option value="confirmed">Đã xác nhận</option></NativeSelect></Field>
        {fees === 'confirmed' && <Field label="Số tiền phí (đ)"><Input inputMode="numeric" value={feeVnd} onChange={(e) => setFeeVnd(e.target.value)} /></Field>}</div>
      <Field label="Ghi chú cho khách (không bắt buộc)"><Input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></Field>
      <Act id={`prop:${change.ref}`} busy={busy} disabled={!valid} onClick={() => onSubmit({ resolution: 'propose', ...(reason.trim() ? { reason: reason.trim() } : {}), proposal: { lines, fees: { state: fees, ...(fees === 'confirmed' ? { vnd: num(feeVnd) } : {}) } } })}>Gửi đề xuất cho khách</Act>
    </div>
  )
}
export function TxnOrderPage({ code, user, go }: { code: string; user: User; go: Go }) {
  const [o, setO] = useState<TxnOrder | null>(null), [loadError, setLoadError] = useState('')
  const confirm = useConfirm()
  const load = useCallback(async () => { try { setO(await txn.order(code)); setLoadError('') } catch (e) { setLoadError(errorText(e)) } }, [code])
  useEffect(() => { let live = true; txn.order(code).then((d) => { if (live) { setO(d); setLoadError('') } }).catch((e) => { if (live) setLoadError(errorText(e)) }); return () => { live = false } }, [code])
  const { busy, error, run } = useRun(load)
  const [addr, setAddr] = useState(''), [fee, setFee] = useState(''), [payMethod, setPayMethod] = useState<'transfer' | 'cod'>('transfer'), [payAmt, setPayAmt] = useState(''), [proof, setProof] = useState(''), [receivedAt, setReceivedAt] = useState(''), [ful, setFul] = useState<'in_progress' | 'completed'>('in_progress'), [fulNote, setFulNote] = useState(''), [note, setNote] = useState(''), [rej, setRej] = useState('')
  if (!o) return <div className="grid gap-4">{loadError ? <Alert>{loadError}</Alert> : <><Skeleton className="h-9 w-64" /><Skeleton className="h-72 rounded-xl" /></>}</div>
  const v = o.version, edit = can(user, 'orders:update_status'), live = o.status === 'new' || o.status === 'processing'
  const act = (id: string, action: string, body: Record<string, unknown>, ok: string) => run(id, () => txn.orderAction(code, action, { ...body, expected_version: v }), ok)
  const cancellable = live && o.payment !== 'recorded' && o.fulfilment === 'not_started'
  const receivedTime = Date.parse(receivedAt)
  const transfer = o.transferInstruction
  const transferReady = !!transfer && o.payment === 'awaiting' && num(payAmt) === o.payableVnd
    && receivedTime >= Date.parse(transfer.issuedAt)
  const open = o.requests.filter((r) => r.state === 'requested' || r.state === 'proposed')
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title={<>Đơn hàng {o.code} <Badge variant={tone(o.status)} className="ml-2 align-middle">{STATUS[o.status]}</Badge></>} description={`${FEES[o.fees.state]} · ${PAY[o.payment]} · ${FUL[o.fulfilment]} · phiên bản điều khoản ${o.revision}`}
        actions={<Button variant="outline" onClick={() => go('/txn')}><ArrowLeft />Quay lại danh sách</Button>} />
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 content-start gap-4">
          <Card><CardHeader><CardTitle>Sản phẩm &amp; số tiền</CardTitle></CardHeader><CardContent className="grid gap-3"><Lines lines={o.lines} price="unitSellingVnd" />
            <dl className="grid gap-1 px-2 text-sm"><div className="flex justify-between"><dt>Tiền sản phẩm</dt><dd className="tabular-nums">{money(o.merchandiseVnd)}</dd></div>{o.voucherVnd > 0 && <div className="flex justify-between"><dt>Ưu đãi online</dt><dd className="tabular-nums">−{money(o.voucherVnd)}</dd></div>}{o.discountVnd > 0 && <div className="flex justify-between"><dt>Giảm giá báo giá</dt><dd className="tabular-nums">−{money(o.discountVnd)}</dd></div>}
              <div className="flex justify-between"><dt>Phí lắp đặt, vận chuyển</dt><dd className="tabular-nums">{o.fees.state === 'confirmed' ? money(o.fees.vnd) : FEES[o.fees.state]}</dd></div><div className="flex justify-between border-t pt-1 font-medium"><dt>Cần thanh toán</dt><dd className="tabular-nums">{o.payableVnd === null ? 'Chờ xác nhận phí' : money(o.payableVnd)}</dd></div></dl></CardContent></Card>
          <Card><CardHeader><CardTitle>Yêu cầu đổi/hủy của khách ({o.requests.length})</CardTitle></CardHeader><CardContent className="grid gap-3">
            {o.requests.length === 0 && <p className="text-sm text-muted-foreground">Chưa có yêu cầu.</p>}
            {o.requests.map((r) => <div key={r.ref} className="grid gap-2 rounded-md border p-3 text-sm" data-change={r.ref}><div className="flex flex-wrap items-center justify-between gap-2"><b>{r.kind === 'cancel' ? 'Yêu cầu hủy đơn' : 'Yêu cầu thay đổi'} · {r.ref}</b><Badge variant="outline">{CHG[r.state] ?? r.state}</Badge></div>
              {r.message && <p className="rounded-md bg-muted p-2">{r.message}</p>}<span className="text-muted-foreground">{when(r.createdAt)}</span>
              {r.proposal && <p>Đã đề xuất: tạm tính {money(r.proposal.netVnd)}, {r.proposal.payableVnd === null ? 'phí chờ xác nhận' : `cần thanh toán ${money(r.proposal.payableVnd)}`}</p>}
              {edit && (r.state === 'requested' || r.state === 'proposed') && <div className="grid gap-3 border-t pt-3">
                <div className="flex flex-wrap items-end gap-2"><Field label="Lý do từ chối hoặc căn cứ duyệt hủy"><Input value={rej} maxLength={1000} onChange={(e) => setRej(e.target.value)} /></Field>
                  <Act id={`rej:${r.ref}`} busy={busy} variant="outline" onClick={() => void run(`rej:${r.ref}`, () => txn.resolveChange(code, r.ref, { resolution: 'reject', ...(rej.trim() ? { reason: rej.trim() } : {}), expected_version: v }), 'Đã từ chối yêu cầu.')}>Từ chối</Act>
                  {r.kind === 'cancel' && r.state === 'requested' && cancellable && <Act id={`can:${r.ref}`} busy={busy} disabled={!rej.trim()} variant="destructive" onClick={async () => { if (await confirm({ title: `Chấp nhận hủy đơn ${o.code}?`, description: 'Đơn sẽ chuyển sang "Đã huỷ" và hướng dẫn thanh toán đang mở bị thu hồi. Không có hoàn tiền trong hệ thống.', confirmLabel: 'Chấp nhận hủy', destructive: true })) void run(`can:${r.ref}`, () => txn.resolveChange(code, r.ref, { resolution: 'accept_cancel', reason: rej.trim(), expected_version: v }), 'Đã chấp nhận hủy đơn.') }}>Chấp nhận hủy</Act>}</div>
                {r.kind === 'change' && <ProposalEditor order={o} change={r} busy={busy} onSubmit={(body) => void run(`prop:${r.ref}`, () => txn.resolveChange(code, r.ref, { ...body, expected_version: v }), 'Đã gửi đề xuất.')} />}</div>}</div>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Lịch sử</CardTitle></CardHeader><CardContent><ul className="grid gap-1 text-sm">{o.staffHistory.map((e, i) => <li key={i} className="flex justify-between gap-3"><span>{e.kind}{e.customerVisible ? '' : ' (nội bộ)'} · {e.actor}{e.detail ? ` — ${e.detail}` : ''}</span><span className="text-muted-foreground">{when(e.at)}</span></li>)}</ul>
            {o.payments.length > 0 && <><h4 className="mt-3 text-sm font-medium">Thanh toán đã ghi nhận</h4><ul className="text-sm">{o.payments.map((p, i) => <li key={i}>{p.method === 'cod' ? 'Thu hộ khi nhận (COD)' : 'Chuyển khoản'} · {money(p.amountVnd)} · tham chiếu {p.proofRef} · {when(p.at)}</li>)}</ul></>}
            {o.fulfilments.length > 0 && <><h4 className="mt-3 text-sm font-medium">Thực hiện</h4><ul className="text-sm">{o.fulfilments.map((f, i) => <li key={i}>{FUL[f.state === 'in_progress' ? 'in_progress' : 'completed']}{f.note ? ` — ${f.note}` : ''} · {when(f.at)}</li>)}</ul></>}</CardContent></Card>
        </div>
        <div className="order-first grid min-w-0 content-start gap-4 lg:order-none">
          <Card><CardHeader><CardTitle>Khách hàng</CardTitle></CardHeader><CardContent className="grid gap-1 text-sm"><p className="font-medium">{o.contact.name}</p><p><a className="text-brand hover:underline" href={`tel:${o.contact.phone}`}>{o.contact.phone}</a></p>{o.contact.email && <p>{o.contact.email}</p>}<p>{o.contact.address ?? <span className="text-muted-foreground">Chưa có địa chỉ giao nhận</span>}</p>{o.contact.note && <p className="mt-2 rounded-md bg-muted p-2">Ghi chú: {o.contact.note}</p>}</CardContent></Card>
          {edit && live && <Card><CardHeader><CardTitle>Xử lý</CardTitle></CardHeader><CardContent className="grid gap-4">
            <div className="flex flex-wrap gap-2">{o.status === 'new' && <Act id="st:processing" busy={busy} onClick={() => void act('st:processing', 'status', { status: 'processing' }, 'Đã bắt đầu xử lý.')}>Bắt đầu xử lý</Act>}{o.status === 'processing' && <Act id="st:done" busy={busy} onClick={() => void act('st:done', 'status', { status: 'done' }, 'Đã hoàn tất đơn.')}>Hoàn tất</Act>}</div>
            <div className="grid gap-2"><Field label="Địa chỉ giao nhận"><Input value={addr} maxLength={300} onChange={(e) => setAddr(e.target.value)} placeholder={o.contact.address ?? 'Nhập địa chỉ'} /></Field><Act id="addr" busy={busy} variant="outline" disabled={addr.trim().length < 5} onClick={() => void act('addr', 'details', { address: addr.trim() }, 'Đã ghi địa chỉ.').then(() => setAddr(''))}>Lưu địa chỉ</Act></div>
            {o.fees.state === 'pending' && <div className="grid gap-2"><Field label="Phí lắp đặt, vận chuyển (đ)"><Input inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} /></Field><Act id="fees" busy={busy} disabled={!(num(fee) >= 0)} onClick={() => void act('fees', 'fees', { feesVnd: num(fee) }, 'Đã xác nhận phí.').then(() => setFee(''))}>Xác nhận phí</Act></div>}
            {o.payment === 'not_requested' && o.fees.state === 'confirmed' && (o.payableVnd ?? 0) > 0 && !!o.contact.address && <div className="grid gap-2"><p className="text-sm text-muted-foreground">Cần có địa chỉ giao nhận và phí đã xác nhận.</p><Act id="inst" busy={busy} variant="outline" onClick={() => void act('inst', 'instruction', { method: 'transfer' }, 'Đã phát hành hướng dẫn chuyển khoản.')}>Phát hành hướng dẫn chuyển khoản</Act></div>}
            {o.payment !== 'recorded' && o.payableVnd !== 0 && <div className="grid gap-2"><b className="text-sm">Ghi nhận thanh toán</b><NativeSelect aria-label="Hình thức" value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'transfer' | 'cod')}><option value="transfer">Chuyển khoản</option><option value="cod">Thu hộ khi nhận (COD)</option></NativeSelect>
              <Field label="Số tiền (đ)"><Input inputMode="numeric" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /></Field><Field label="Tham chiếu chứng từ"><Input value={proof} maxLength={200} onChange={(e) => setProof(e.target.value)} /></Field>
              {payMethod === 'transfer' && <><p className="text-sm text-muted-foreground">{transfer ? 'Đối chiếu chứng từ với hướng dẫn đang mở và số tiền cần thanh toán.' : 'Chuyển khoản chưa có hướng dẫn hợp lệ cần được nhân viên đối soát.'}</p><Field label="Thời điểm nhận tiền theo chứng từ"><Input type="datetime-local" step="0.001" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></Field></>}
              <Act id="pay" busy={busy} variant="outline" disabled={!(num(payAmt) >= 1) || !proof.trim() || (payMethod === 'transfer' && !transferReady)}
                onClick={() => {
                  if (payMethod === 'transfer' && receivedTime > Date.now()) { toast.error('Thời điểm nhận tiền phải là thời điểm đã xảy ra.'); return }
                  void act('pay', 'payments', { method: payMethod, amountVnd: num(payAmt), proofRef: proof.trim(),
                    ...(payMethod === 'transfer' && transferReady && transfer ? { instructionId: transfer.id, receivedAt: new Date(receivedTime).toISOString() } : {}),
                  }, 'Đã ghi nhận thanh toán.')
                }}>Ghi nhận</Act></div>}
            <div className="grid gap-2"><b className="text-sm">Thực hiện đơn</b><NativeSelect aria-label="Trạng thái thực hiện" value={ful} onChange={(e) => setFul(e.target.value as 'in_progress' | 'completed')}><option value="in_progress">Đang thực hiện</option><option value="completed">Hoàn tất thực hiện</option></NativeSelect><Field label="Ghi chú"><Input value={fulNote} maxLength={1000} onChange={(e) => setFulNote(e.target.value)} /></Field>
              <Act id="ful" busy={busy} variant="outline" onClick={() => void act('ful', 'fulfilments', { state: ful, ...(fulNote.trim() ? { note: fulNote.trim() } : {}) }, 'Đã ghi nhận thực hiện.').then(() => setFulNote(''))}>Ghi nhận</Act></div>
          </CardContent></Card>}
          {can(user, 'orders:edit_note') && <Card><CardHeader><CardTitle>Ghi chú nội bộ</CardTitle></CardHeader><CardContent className="grid gap-2"><Textarea value={note} rows={3} maxLength={1500} onChange={(e) => setNote(e.target.value)} /><Act id="note" busy={busy} variant="outline" disabled={!note.trim()} onClick={() => void act('note', 'note', { note: note.trim() }, 'Đã lưu ghi chú.').then(() => setNote(''))}>Lưu ghi chú</Act></CardContent></Card>}
          {open.length > 0 && <Alert tone="error">Có {open.length} yêu cầu đổi/hủy đang chờ xử lý.</Alert>}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ RFQ
export function TxnRfqPage({ code, user, go }: { code: string; user: User; go: Go }) {
  const [r, setR] = useState<TxnRfq | null>(null), [loadError, setLoadError] = useState('')
  const confirm = useConfirm()
  const load = useCallback(async () => { try { setR(await txn.rfq(code)); setLoadError('') } catch (e) { setLoadError(errorText(e)) } }, [code])
  useEffect(() => { let live = true; txn.rfq(code).then((d) => { if (live) { setR(d); setLoadError('') } }).catch((e) => { if (live) setLoadError(errorText(e)) }); return () => { live = false } }, [code])
  const { busy, error, run } = useRun(load)
  const [price, setPrice] = useState<Record<string, string>>({}), [qty, setQty] = useState<Record<string, string>>({}), [discount, setDiscount] = useState('0'), [fees, setFees] = useState<'none' | 'confirmed'>('none'), [feeVnd, setFeeVnd] = useState(''), [expires, setExpires] = useState(''), [terms, setTerms] = useState('')
  const [extVersion, setExtVersion] = useState(''), [extChannel, setExtChannel] = useState(''), [extAt, setExtAt] = useState(''), [extRef, setExtRef] = useState(''), [msg, setMsg] = useState(''), [kind, setKind] = useState<'negotiation_note' | 'adjustment_answered' | 'adjustment_declined'>('negotiation_note'), [note, setNote] = useState('')
  if (!r) return <div className="grid gap-4">{loadError ? <Alert>{loadError}</Alert> : <><Skeleton className="h-9 w-64" /><Skeleton className="h-72 rounded-xl" /></>}</div>
  const edit = can(user, 'quotes:update'), live = r.status === 'new' || r.status === 'processing', v = r.version
  const lines = r.lines.map((l) => ({ sku: l.sku, qty: num(qty[l.sku] ?? String(l.qty)), unitVnd: num(price[l.sku] ?? '') }))
  const expiryTime = Date.parse(expires)
  const issueOk = lines.every((l) => l.qty >= 1 && l.qty <= 99 && l.unitVnd >= 1) && num(discount) >= 0 && (fees === 'none' || num(feeVnd) >= 0) && terms.trim().length > 0 && Number.isFinite(expiryTime)
  const issued = r.versions.find((x) => x.state === 'issued')
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title={<>Yêu cầu báo giá {r.code} <Badge variant={tone(r.status)} className="ml-2 align-middle">{STATUS[r.status]}</Badge></>} description={`Gửi lúc ${when(r.createdAt)} · báo giá: ${r.offer === 'none' ? 'chưa có' : r.offer === 'quoted' ? 'đang chờ khách' : r.offer === 'accepted' ? 'khách đã chấp nhận' : r.offer === 'declined' ? 'khách từ chối' : 'đã đóng'}`}
        actions={<Button variant="outline" onClick={() => go('/txn/rfqs')}><ArrowLeft />Quay lại danh sách</Button>} />
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 content-start gap-4">
          <Card><CardHeader><CardTitle>Sản phẩm khách yêu cầu</CardTitle></CardHeader><CardContent><Lines lines={r.lines} />{r.lines.some((l) => l.desiredUnitVnd) && <p className="mt-2 px-2 text-xs text-muted-foreground">Giá mong muốn của khách (không ràng buộc): {r.lines.filter((l) => l.desiredUnitVnd).map((l) => `${l.code ?? l.sku}: ${money(l.desiredUnitVnd)}`).join(' · ')}</p>}</CardContent></Card>
          <Card><CardHeader><CardTitle>Các phiên bản báo giá ({r.versions.length})</CardTitle></CardHeader><CardContent className="grid gap-3">
            {r.versions.length === 0 && <p className="text-sm text-muted-foreground">Chưa phát hành báo giá.</p>}
            {[...r.versions].reverse().map((x) => <div key={x.version} className="grid gap-2 rounded-md border p-3 text-sm" data-version={x.version}><div className="flex flex-wrap items-center justify-between gap-2"><b>Lần {x.version}</b><Badge variant="outline">{VSTATE[x.state] ?? x.state}</Badge></div>
              <Lines lines={x.lines} price="unitVnd" /><p>Tạm tính {money(x.subtotalVnd)}{x.discountVnd ? ` − giảm ${money(x.discountVnd)}` : ''} + phí {x.fees.state === 'confirmed' ? money(x.fees.vnd) : 'không có'} = <b>{money(x.totalVnd)}</b></p><p className="text-muted-foreground">Phát hành {when(x.issuedAt)}{x.expiresAt ? ` · hiệu lực đến ${when(x.expiresAt)}` : ' · không giới hạn thời gian'}</p><p>{x.terms}</p>
              {edit && x.state === 'issued' && <Act id={`wd:${x.version}`} busy={busy} variant="outline" onClick={async () => { if (await confirm({ title: `Thu hồi báo giá lần ${x.version}?`, description: 'Khách sẽ không thể chấp nhận báo giá này nữa.', confirmLabel: 'Thu hồi', destructive: true })) void run(`wd:${x.version}`, () => txn.withdrawVersion(code, x.version, { expected_version: v }), 'Đã thu hồi báo giá.') }}>Thu hồi</Act>}</div>)}
            {r.orderCode && <p className="text-sm">Đơn hàng tạo từ báo giá: <Link go={go} to={`/txn/orders/${r.orderCode}`}>{r.orderCode}</Link></p>}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Lịch sử</CardTitle></CardHeader><CardContent><ul className="grid gap-1 text-sm">{r.history.map((e, i) => <li key={i} className="flex justify-between gap-3"><span>{e.kind} · {e.actor}{e.detail ? ` — ${e.detail}` : ''}</span><span className="text-muted-foreground">{when(e.at)}</span></li>)}</ul></CardContent></Card>
        </div>
        <div className="order-first grid min-w-0 content-start gap-4 lg:order-none">
          <Card><CardHeader><CardTitle>Khách hàng</CardTitle></CardHeader><CardContent className="grid gap-1 text-sm"><p className="font-medium">{r.contact.name}</p><p><a className="text-brand hover:underline" href={`tel:${r.contact.phone}`}>{r.contact.phone}</a></p>{r.contact.email && <p>{r.contact.email}</p>}{r.contact.note && <p className="mt-2 rounded-md bg-muted p-2">Ghi chú: {r.contact.note}</p>}</CardContent></Card>
          {edit && live && !r.orderCode && <Card><CardHeader><CardTitle>Phát hành báo giá mới</CardTitle></CardHeader><CardContent className="grid gap-3">
            {issued && <p className="text-sm text-muted-foreground">Báo giá lần {issued.version} đang hiệu lực sẽ được thay thế.</p>}
            {r.lines.map((l) => <div key={l.sku} className="grid grid-cols-[minmax(0,1fr)_4rem_7rem] items-end gap-2"><span className="truncate text-sm">{l.code ?? l.sku}</span><Field label="SL"><Input inputMode="numeric" value={qty[l.sku] ?? String(l.qty)} onChange={(e) => setQty({ ...qty, [l.sku]: e.target.value })} /></Field><Field label="Đơn giá (đ)"><Input inputMode="numeric" value={price[l.sku] ?? ''} onChange={(e) => setPrice({ ...price, [l.sku]: e.target.value })} /></Field></div>)}
            <Field label="Giảm giá chung (đ)"><Input inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
            <Field label="Phí lắp đặt, vận chuyển"><NativeSelect value={fees} onChange={(e) => setFees(e.target.value as 'none' | 'confirmed')}><option value="none">Không có phí</option><option value="confirmed">Đã xác nhận</option></NativeSelect></Field>{fees === 'confirmed' && <Field label="Số tiền phí (đ)"><Input inputMode="numeric" value={feeVnd} onChange={(e) => setFeeVnd(e.target.value)} /></Field>}
            <Field label="Hết hạn lúc (bắt buộc)"><Input type="datetime-local" required value={expires} onChange={(e) => setExpires(e.target.value)} /></Field><Field label="Điều khoản"><Textarea rows={3} maxLength={4000} value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
            <Act id="issue" busy={busy} disabled={!issueOk} onClick={() => {
              if (expiryTime <= Date.now()) { toast.error('Hạn báo giá phải sau thời điểm hiện tại.'); return }
              void run('issue', () => txn.issueVersion(code, { lines, discountVnd: num(discount), fees: { state: fees, ...(fees === 'confirmed' ? { vnd: num(feeVnd) } : {}) }, expiresAt: new Date(expiryTime).toISOString(), terms: terms.trim(), expected_version: v }), 'Đã phát hành báo giá.')
            }}>Phát hành báo giá</Act>
          </CardContent></Card>}
          {edit && live && !r.orderCode && r.versions.some((x) => x.state === 'issued') && <Card><CardHeader><CardTitle>Khách chấp nhận ngoài hệ thống</CardTitle></CardHeader><CardContent className="grid gap-3"><p className="text-xs text-muted-foreground">Ghi nhận khi khách đồng ý qua điện thoại/Zalo… Cần bằng chứng đầy đủ.</p>
            <Field label="Báo giá lần"><NativeSelect value={extVersion} onChange={(e) => setExtVersion(e.target.value)}><option value="">Chọn…</option>{r.versions.filter((x) => x.state === 'issued').map((x) => <option key={x.version} value={x.version}>Lần {x.version}</option>)}</NativeSelect></Field>
            <Field label="Kênh (điện thoại, Zalo…)"><Input value={extChannel} maxLength={60} onChange={(e) => setExtChannel(e.target.value)} /></Field><Field label="Thời điểm khách đồng ý"><Input type="datetime-local" value={extAt} onChange={(e) => setExtAt(e.target.value)} /></Field><Field label="Tham chiếu (mã cuộc gọi, tin nhắn…)"><Input value={extRef} maxLength={200} onChange={(e) => setExtRef(e.target.value)} /></Field>
            <Act id="ext" busy={busy} variant="outline" disabled={!extVersion || !extChannel.trim() || !extAt || !extRef.trim()} onClick={async () => { if (await confirm({ title: 'Ghi nhận khách đã chấp nhận?', description: `Hệ thống sẽ tạo đơn hàng từ báo giá lần ${extVersion}. Không thể hoàn tác.`, confirmLabel: 'Tạo đơn hàng' })) void run('ext', () => txn.externalAcceptance(code, { version: Number(extVersion), evidence: { channel: extChannel.trim(), recordedAt: new Date(extAt).toISOString(), reference: extRef.trim() }, expected_version: v }), 'Đã tạo đơn hàng từ báo giá.') }}>Ghi nhận &amp; tạo đơn</Act></CardContent></Card>}
          {edit && live && <Card><CardHeader><CardTitle>Trao đổi với khách</CardTitle></CardHeader><CardContent className="grid gap-2"><NativeSelect aria-label="Loại" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="negotiation_note">Ghi chú hiển thị cho khách</option><option value="adjustment_answered">Phản hồi đề nghị điều chỉnh</option><option value="adjustment_declined">Từ chối đề nghị điều chỉnh</option></NativeSelect>
            <Textarea rows={3} maxLength={1500} value={msg} onChange={(e) => setMsg(e.target.value)} /><Act id="event" busy={busy} variant="outline" disabled={!msg.trim()} onClick={() => void run('event', () => txn.rfqEvent(code, { kind, message: msg.trim(), expected_version: v }), 'Đã gửi.').then(() => setMsg(''))}>Gửi</Act></CardContent></Card>}
          {edit && live && <Card><CardHeader><CardTitle>Xử lý</CardTitle></CardHeader><CardContent className="grid gap-2"><div className="flex flex-wrap gap-2">{r.status === 'new' && <Act id="st:processing" busy={busy} onClick={() => void run('st:processing', () => txn.rfqStatus(code, 'processing', v), 'Đã bắt đầu xử lý.')}>Bắt đầu xử lý</Act>}{r.status === 'processing' && <Act id="st:done" busy={busy} onClick={() => void run('st:done', () => txn.rfqStatus(code, 'done', v), 'Đã hoàn tất.')}>Hoàn tất</Act>}
            <Act id="st:cancelled" busy={busy} variant="destructive" onClick={async () => { if (await confirm({ title: `Huỷ yêu cầu ${r.code}?`, description: 'Không thể đổi lại.', confirmLabel: 'Huỷ yêu cầu', destructive: true })) void run('st:cancelled', () => txn.rfqStatus(code, 'cancelled', v), 'Đã huỷ.') }}>Huỷ</Act></div>
            <Textarea rows={2} maxLength={1500} placeholder="Ghi chú nội bộ" value={note} onChange={(e) => setNote(e.target.value)} /><Act id="note" busy={busy} variant="outline" disabled={!note.trim()} onClick={() => void run('note', () => txn.rfqNote(code, note.trim(), v), 'Đã lưu ghi chú.').then(() => setNote(''))}>Lưu ghi chú nội bộ</Act></CardContent></Card>}
        </div>
      </div>
    </div>
  )
}
