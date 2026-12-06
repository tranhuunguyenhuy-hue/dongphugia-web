// Project CA (#618) M1: manufacturer-first catalogue (dpg_catalog). Admin only. One page: readiness summary, the private import (upload the gzip bundle in
// chunks; the heavy import steps run in the engineering TEST lane, not here: measured on TEST, the Edge Function stops them with `CPU Time exceeded`),
// rollback of the latest batch, exceptions and the CA-D12 controlled exception entry. Nothing here publishes, prices or deletes:
// every action goes through the audited admin API and a batch can be rolled back exactly (latest first).
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { UPLOAD_CHUNK, catalogue, errorText, toBase64, type CatEligibility, type CatException, type CatSummary, type User, can } from './api'
import { Alert, CTA, EmptyState, NativeSelect, PageHeader, toast, useConfirm } from './ui'

const CatalogueOptionDetail = lazy(() => import('./CatalogueOptionDetail'))

const sha256Hex = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
const PERMITS = [['list', 'Hiển thị'], ['quote', 'Báo giá'], ['buy', 'Mua'], ['index', 'Cho phép lập chỉ mục']] as const
const EX_STATE: Record<CatException['state'], string> = { open: 'Đang mở', resolved: 'Đã xử lý', accepted: 'Chấp nhận' }
const KIND: Record<string, string> = { code_conflict: 'Mã trùng giữa hai trang', placeholder_only: 'Chỉ có mã giữ chỗ', ambiguous_code: 'Mã gộp nhiều tùy chọn', price_conflict: 'Giá mâu thuẫn', unassigned_type: 'Chưa gán loại', duplicate_legacy: 'Nhiều dòng cũ cùng mã' }
const when = (v: string) => new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
const num = (v: number) => new Intl.NumberFormat('vi-VN').format(v)

export function CataloguePage({ user }: { user: User }) {
  const confirm = useConfirm()
  const writable = can(user, 'catalogue:write')
  const [sum, setSum] = useState<CatSummary | null>(null), [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null), [uploaded, setUploaded] = useState<{ id: string; sha256: string; parts: number } | null>(null), [progress, setProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const [exState, setExState] = useState('open'), [exs, setExs] = useState<{ items: CatException[]; total: number } | null>(null)
  const [elig, setElig] = useState<CatEligibility[]>([]), [form, setForm] = useState({ sku_id: '', reason: '', evidence_url: '', permits: ['list', 'quote'] as string[] })

  const reload = useCallback(async () => {
    try { setSum(await catalogue.summary()) } catch (e) { setError(errorText(e)) } // an action error stays visible after the refresh
    catalogue.eligibility().then(setElig).catch(() => undefined)
  }, [])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => { let live = true; catalogue.exceptions({ state: exState, page: 1 }).then((d) => { if (live) setExs(d) }).catch(() => undefined); return () => { live = false } }, [exState, sum])

  async function upload() {
    if (!file) return
    setBusy(true); setError(''); setUploaded(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const b64 = toBase64(bytes)
      const id = crypto.randomUUID(), total = Math.ceil(b64.length / UPLOAD_CHUNK)
      for (let seq = 0; seq < total; seq++) {
        setProgress(`Đang tải lên ${seq + 1}/${total}`)
        await catalogue.uploadChunk({ upload_id: id, seq, total, payload: b64.slice(seq * UPLOAD_CHUNK, (seq + 1) * UPLOAD_CHUNK) })
      }
      setUploaded({ id, sha256: await sha256Hex(bytes), parts: total }); setProgress('')
      toast.success('Đã tải lên tệp dữ liệu nhập')
      await reload()
    } catch (e) { setError(errorText(e)); setProgress('') } finally { setBusy(false) }
  }
  async function rollback(id: number) {
    if (!(await confirm({ title: `Hoàn tác lượt nhập #${id}?`, description: 'Khôi phục chính xác dữ liệu trước lượt này. Chỉ lượt gần nhất mới hoàn tác được.', confirmLabel: 'Hoàn tác', destructive: true }))) return
    setBusy(true)
    try { await catalogue.rollback(id); toast.success(`Đã hoàn tác lượt #${id}`) } catch (e) { setError(errorText(e)) } finally { setBusy(false); await reload() }
  }
  async function createException() {
    setBusy(true)
    try {
      await catalogue.createEligibility({ sku_id: Number(form.sku_id), permits: form.permits, reason: form.reason, evidence_url: form.evidence_url })
      toast.success('Đã ghi nhận ngoại lệ có kiểm soát'); setForm({ sku_id: '', reason: '', evidence_url: '', permits: ['list', 'quote'] })
    } catch (e) { setError(errorText(e)) } finally { setBusy(false); await reload() }
  }
  const latest = sum?.batches.find((b) => b.state === 'applied')
  const cards = sum ? sum.readiness.reduce((a, r) => ({ cards: a.cards + Number(r.cards), ready: a.ready + Number(r.ready_cards) }), { cards: 0, ready: 0 }) : null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <PageHeader title="Danh mục hãng (TOTO, INAX)" description="Dữ liệu lấy từ trang chính thức của hãng, gắn giá DPG chỉ khi đúng cùng mã. Đây là môi trường thử nghiệm; chưa công khai gì ra website." />
      {error && <Alert>{error}</Alert>}
      {sum && cards && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card><CardHeader><CardTitle className="text-sm">Thẻ sản phẩm</CardTitle></CardHeader><CardContent><div className="text-2xl font-semibold">{num(cards.cards)}</div><p className="text-xs text-muted-foreground">{num(cards.ready)} thẻ đủ điều kiện hiển thị theo quy tắc</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">Cho phép (mã)</CardTitle></CardHeader><CardContent><div className="text-2xl font-semibold">{num(sum.eligibility.can_list)}</div><p className="text-xs text-muted-foreground">mua {num(sum.eligibility.can_buy)} · báo giá {num(sum.eligibility.can_quote)} · ngoại lệ {num(sum.eligibility.via_exception)}</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">Giá</CardTitle></CardHeader><CardContent><div className="text-2xl font-semibold">{num(sum.prices.find((p) => p.status === 'valid')?.n ?? 0)}</div><p className="text-xs text-muted-foreground">hợp lệ · mất hiệu lực {num(sum.prices.find((p) => p.status === 'invalidated')?.n ?? 0)}</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">Ngoại lệ đang mở</CardTitle></CardHeader><CardContent><div className="text-2xl font-semibold">{num(sum.exceptions.filter((e) => e.state === 'open').reduce((a, e) => a + Number(e.n), 0))}</div><p className="text-xs text-muted-foreground">ngoại lệ có kiểm soát đang hiệu lực: {num(sum.eligibility_exceptions.active)}</p></CardContent></Card>
        </div>
      )}
      <Suspense fallback={<p role="status">Đang tải tra cứu SKU…</p>}><CatalogueOptionDetail /></Suspense>
      {writable && (
        <Card>
          <CardHeader><CardTitle className="text-base">Nhập dữ liệu</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-sm text-muted-foreground">Chọn tệp <code>ca-import-bundle.json.gz</code> do kỹ thuật cung cấp (riêng tư, không đưa lên GitHub). Tệp được tải lên theo từng phần và lưu tạm trong cơ sở dữ liệu thử nghiệm. Các bước nhập nặng do kỹ thuật chạy bằng lane riêng (nền tảng giới hạn CPU nên không chạy được trong trang này); chạy lại không tạo thay đổi trùng.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="file" accept=".gz,application/gzip" aria-label="Tệp dữ liệu nhập" className="max-w-sm" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setUploaded(null); setProgress('') }} />
              <Button className={CTA} disabled={!file || busy} onClick={upload}>{busy ? <Loader2 className="size-4 animate-spin" /> : null}Tải lên</Button>
            </div>
            {progress && <p role="status" className="text-sm">{progress}</p>}
            {uploaded && (
              <div role="status" className="grid gap-1 text-sm">
                <p>Đã tải lên {uploaded.parts} phần. Báo cho kỹ thuật mã tải lên và mã băm bên dưới để chạy các bước nhập.</p>
                <p>Mã tải lên: <code className="break-all">{uploaded.id}</code></p>
                <p>sha256: <code className="break-all">{uploaded.sha256}</code></p>
              </div>
            )}
            {!!sum?.uploads.length && (
              <div className="grid gap-1 text-sm">
                <p className="font-medium">Tệp đã tải lên đang chờ nhập</p>
                <ul className="grid gap-1">{sum.uploads.map((u) => <li key={u.upload_id}><code className="break-all">{u.upload_id}</code> · {num(Number(u.chunks))}/{num(Number(u.total))} phần · {when(u.started)}</li>)}</ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle className="text-base">Các lượt nhập gần đây</CardTitle></CardHeader>
        <CardContent>
          {!sum?.batches.length ? <EmptyState title="Chưa có lượt nhập nào" /> : (
            <ul className="grid gap-1 text-sm">{sum.batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-2"><span className="font-medium">#{b.id}</span><span>{b.label}</span><span className="text-muted-foreground">{when(b.created_at)} · {num(b.changes)} thay đổi</span>
                <Badge variant={b.state === 'applied' ? 'secondary' : 'outline'}>{b.state === 'applied' ? 'Đã áp dụng' : 'Đã hoàn tác'}</Badge>
                {writable && latest?.id === b.id && <Button size="sm" variant="outline" disabled={busy} onClick={() => rollback(Number(b.id))}>Hoàn tác lượt này</Button>}
              </li>))}</ul>)}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Ngoại lệ cần xem</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <div className="max-w-xs"><NativeSelect aria-label="Trạng thái ngoại lệ" value={exState} onChange={(e) => setExState(e.target.value)}>{Object.entries(EX_STATE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></div>
          {!exs?.items.length ? <EmptyState title="Không có ngoại lệ ở trạng thái này" /> : (
            <ul className="grid gap-1 text-sm">{exs.items.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2"><Badge variant="outline">{KIND[x.kind] ?? x.kind}</Badge><span className="font-mono text-xs">{x.subject}</span>
                <details className="basis-full">
                  <summary>Chi tiết ngoại lệ #{x.id}</summary>
                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(x.detail, null, 2)}</pre>
                </details>
                {writable && x.revision && (['open', 'resolved', 'accepted'] as const).filter((s) => s !== x.state).map((s) => <Button key={s} size="sm" variant="ghost" disabled={busy} onClick={async () => {
                  setBusy(true); setError('')
                  try { await catalogue.setExceptionState(x, s) }
                  catch (e) { setError(errorText(e)) }
                  finally { await reload(); setBusy(false) }
                }}>{EX_STATE[s]}</Button>)}
              </li>))}</ul>)}
          {exs && exs.total > exs.items.length && <p className="text-xs text-muted-foreground">Hiển thị {exs.items.length}/{num(exs.total)} mục đầu tiên.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Ngoại lệ có kiểm soát (CA-D12)</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">Cho phép một mã đủ điều kiện hiển thị dù thiếu dữ liệu tối thiểu. Không xác nhận hãng đã kiểm chứng và không thể vượt qua mã đang bị giữ do xung đột.</p>
          {writable && (
            <div className="grid max-w-xl gap-2">
              <Input inputMode="numeric" placeholder="Mã nội bộ của sku (số)" aria-label="Mã sku" value={form.sku_id} onChange={(e) => setForm({ ...form, sku_id: e.target.value.replace(/\D/g, '') })} />
              <Textarea placeholder="Lý do (ít nhất 5 ký tự)" aria-label="Lý do" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              <Input placeholder="Đường dẫn bằng chứng (https://…)" aria-label="Đường dẫn bằng chứng" value={form.evidence_url} onChange={(e) => setForm({ ...form, evidence_url: e.target.value })} />
              <div className="flex flex-wrap gap-3 text-sm">{PERMITS.map(([v, l]) => <label key={v} className="flex items-center gap-1"><input type="checkbox" checked={form.permits.includes(v)} onChange={(e) => setForm({ ...form, permits: e.target.checked ? [...form.permits, v] : form.permits.filter((p) => p !== v) })} />{l}</label>)}</div>
              <div><Button className={CTA} disabled={busy || !form.sku_id || form.reason.trim().length < 5 || !form.evidence_url.startsWith('https://') || form.permits.length === 0} onClick={createException}>Ghi nhận ngoại lệ</Button></div>
            </div>
          )}
          {elig.length === 0 ? <EmptyState title="Chưa có ngoại lệ có kiểm soát" /> : (
            <ul className="grid gap-1 text-sm">{elig.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{e.mfr_code}</span><span>{e.permits.join(', ')}</span><span className="text-muted-foreground">{e.reviewer} · {when(e.created_at)}</span>
                <Badge variant={e.status === 'active' ? 'secondary' : 'outline'}>{e.status === 'active' ? 'Đang hiệu lực' : 'Đã thu hồi'}</Badge>
                {writable && e.status === 'active' && <Button size="sm" variant="outline" disabled={busy} onClick={async () => { try { await catalogue.revokeEligibility(Number(e.id)); await reload() } catch (err) { setError(errorText(err)) } }}>Thu hồi</Button>}
              </li>))}</ul>)}
        </CardContent>
      </Card>
    </div>
  )
}
