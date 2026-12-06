import { useState, useSyncExternalStore } from 'react'
import { Alert, Button, ConfigProvider, Descriptions, Input, Tag } from 'antd'
import { catalogue, errorText, type CatOption } from './api'
import cl06 from './design/cl06-theme.json'
import { NativeSelect } from './ui'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

const motionQuery = '(prefers-reduced-motion: reduce)'
function subscribeMotion(update: () => void) {
  const query = matchMedia(motionQuery)
  query.addEventListener('change', update)
  return () => query.removeEventListener('change', update)
}
const reducedMotion = () => matchMedia(motionQuery).matches
const ok = (value: boolean) => value ? 'Có' : 'Không'

function OptionDescription({ option }: { option: CatOption }) {
  return (
    <article className="min-w-0 break-words">
      <h3 className="mb-2 flex flex-wrap items-center gap-2 font-medium">
        {option.mfr_code}
        <Tag color={option.identity_blocked ? 'error' : option.can_list ? 'success' : 'warning'}>
          {option.identity_blocked ? 'Đang giữ' : option.can_list ? 'Được hiển thị' : 'Chưa được hiển thị'}
        </Tag>
      </h3>
      <Descriptions size="small" column={{ xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2 }} items={[
        { key: 'sku', label: 'SKU nội bộ', children: option.sku_id },
        { key: 'card', label: 'Card nội bộ', children: option.product_id },
        { key: 'label', label: 'Nhãn tùy chọn', children: option.option_label ?? 'Chưa xác nhận' },
        { key: 'type', label: 'Loại', children: option.type48 ?? 'Chưa gán' },
        { key: 'ready', label: 'Dữ liệu sẵn sàng', children: ok(option.data_ready) },
        { key: 'requirements', label: 'Đủ thuộc tính thiết yếu', children: ok(option.essentials_ok) },
        { key: 'media', label: 'Có dữ liệu ảnh', children: ok(option.media_any) },
        { key: 'specs', label: 'Có thông số', children: ok(option.specs_any) },
        { key: 'priced', label: 'Có giá hợp lệ', children: ok(option.priced) },
        { key: 'buy', label: 'Cho phép mua', children: ok(option.can_buy) },
        { key: 'quote', label: 'Cho phép báo giá', children: ok(option.can_quote) },
        { key: 'index', label: 'Cho phép lập chỉ mục', children: ok(option.can_index) },
        { key: 'exception', label: 'Qua ngoại lệ', children: ok(option.via_exception) },
        { key: 'aliases', label: 'Mã đối chiếu', children: option.aliases.join(', ') || 'Chưa có' },
      ]} />
    </article>
  )
}

export default function CatalogueOptionDetail() {
  const reduce = useSyncExternalStore(subscribeMotion, reducedMotion)
  const [brand, setBrand] = useState('TOTO')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Awaited<ReturnType<typeof catalogue.option>> | null>(null)

  return (
    <ConfigProvider prefixCls="cl06" theme={{ ...cl06.theme, token: { ...cl06.theme.token, motion: !reduce } }}>
      <Card>
        <CardHeader><CardTitle className="text-base">Tra cứu SKU</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
            event.preventDefault()
            if (loading || !code.trim()) return
            setLoading(true)
            setResult(null)
            setError('')
            try { setResult(await catalogue.option(brand, code)) }
            catch (e) { setError(errorText(e)) }
            finally { setLoading(false) }
          }}>
            <label className="grid gap-1 text-sm">Hãng
              <NativeSelect value={brand} disabled={loading} onChange={(e) => { setBrand(e.target.value); setResult(null); setError('') }}>
                <option value="TOTO">TOTO</option><option value="INAX">INAX</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm">Mã hãng hoặc mã đối chiếu
              <Input maxLength={120} spellCheck={false} value={code} disabled={loading}
                onChange={(e) => { setCode(e.target.value); setResult(null); setError('') }} />
            </label>
            <Button htmlType="submit" type="primary" loading={loading} disabled={!code.trim()}>Tra cứu</Button>
          </form>
          {error && <Alert type="error" message={error} showIcon />}
          <div aria-live="polite" aria-atomic="true">
            {result?.held_code && <Alert type="warning" message="Mã đang bị giữ do xung đột định danh." showIcon />}
            {result && result.items.length === 0 && !result.held_code && <p>Không tìm thấy SKU theo mã đã nhập.</p>}
            {result && result.items.length > 1 && <p>Tìm thấy nhiều SKU theo mã đã nhập.</p>}
          </div>
          {result?.items.map((option) => <OptionDescription key={option.sku_id} option={option} />)}
        </CardContent>
      </Card>
    </ConfigProvider>
  )
}
