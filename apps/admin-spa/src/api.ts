export type Role = 'admin' | 'sale_manager' | 'sale'
export type User = { id: number; email: string; name: string; role: Role; permissions: string[] }
export const can = (user: User, permission: string) => user.permissions.includes('*') || user.permissions.includes(permission)
export type Row = Record<string, unknown>
export type FieldMeta = {
  name: string; label: string; kind: 'text' | 'textarea' | 'html' | 'int' | 'bool' | 'enum' | 'link' | 'media' | 'datetime' | 'strings' | 'ref' | 'json' | 'password' | 'money' | 'email' | 'url'
  required: boolean; max?: number; min?: number; options?: string[]; ref?: string; readOnly: boolean; createOnly?: boolean; list: boolean; slugFrom?: string; initial?: unknown
  nullable: boolean; editable: boolean; upload?: { folder: string; profile: string }
}
export type ResourceMeta = {
  key: string; label: string; group: string; children?: { key: string; column: string }[]; inNav: boolean; canCreate: boolean; canUpdate: boolean; canDelete: boolean; versioned: boolean; searchable: boolean
  fields: FieldMeta[]; relations: { input: string; label: string; ref: string }[]
  filters: { name: string; label: string; kind: 'bool' | 'int' | 'enum'; options?: string[] }[]
}
export class ApiError extends Error { constructor(readonly status: number, readonly code: string, readonly fields: string[] = []) { super(code) } }

const BASE = '/admin-next/api'
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(BASE + path, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, payload?.error?.code ?? 'UNKNOWN', Array.isArray(payload?.error?.fields) ? payload.error.fields : [])
  return payload.data as T
}

export const api = {
  me: () => request<User>('GET', '/me'),
  login: (email: string, password: string) => request<{ user: User; expires_at: string }>('POST', '/login', { email, password }),
  logout: () => request<{ ok: true }>('POST', '/logout', {}),
  schema: () => request<{ resources: ResourceMeta[] }>('GET', '/schema').then((r) => r.resources),
  list: (key: string, params: Record<string, string | number | boolean | undefined>) => {
    const search = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') search.set(k, String(v))
    return request<{ items: Row[]; total: number; page: number; limit: number }>('GET', `/r/${key}?${search}`)
  },
  options: (key: string) => request<{ items: { id: number; label: string }[] }>('GET', `/r/${key}/options`).then((r) => r.items),
  get: (key: string, id: number) => request<Row>('GET', `/r/${key}/${id}`),
  create: (key: string, input: Row) => request<Row>('POST', `/r/${key}`, { input }),
  update: (key: string, id: number, expected_version: number | undefined, input: Row) => request<Row>('PATCH', `/r/${key}/${id}`, { ...(expected_version === undefined ? {} : { expected_version }), input }),
  remove: (key: string, id: number, expected_version: number | undefined) => request<{ ok: true; result: string }>('DELETE', `/r/${key}/${id}`, expected_version === undefined ? {} : { expected_version }),
  variants: (id: number) => request<{ group: string | null; items: { id: number; sku: string; name: string; price: number | null; image_main_url: string | null; color_name: string | null }[] }>('GET', `/products/${id}/variants`),
  linkVariant: (id: number, target_id: number) => request<{ group: string }>('POST', `/products/${id}/variants`, { target_id }),
  unlinkVariant: (id: number, target_id: number) => request<{ ok: true }>('DELETE', `/products/${id}/variants/${target_id}`, {}),
  bulkProducts: (ids: number[], action: string) => request<{ updated: number; skipped: { id: number; reason: string }[] }>('POST', '/products/bulk', { ids, action }),
}

// Display-only media host mapping. Stored URLs are never rewritten: the legacy product CDN hostname has a TLS renewal problem,
// while the same paths are served by the verified default pull zone. Only that exact https host is mapped.
const LEGACY_MEDIA_HOST = 'cdn.dongphugia.com.vn'
const DEFAULT_MEDIA_HOST = 'dpg-products.b-cdn.net'
export function displayMediaUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value)
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && url.hostname === LEGACY_MEDIA_HOST && url.port === '' && !url.username && !url.password) {
      url.hostname = DEFAULT_MEDIA_HOST
      return url.toString()
    }
  } catch { /* not an absolute URL: show as stored */ }
  return raw
}

// Legacy upload route (Cloudflare Images transform + isolated Bunny target): the transform contract is unchanged.
export async function uploadImage(file: File, folder = 'products', profile = 'product'): Promise<string> {
  const form = new FormData(); form.set('file', file); form.set('folder', folder); form.set('profile', profile)
  const response = await fetch('/api/upload-image', { method: 'POST', body: form, credentials: 'same-origin' })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || typeof payload.url !== 'string') throw new ApiError(response.status, payload?.error ?? 'UPLOAD_FAILED')
  return payload.url
}

export const ERROR_TEXT: Record<string, string> = {
  COMMERCE_NOT_READY: 'Hệ thống giao dịch mới chưa sẵn sàng trong môi trường này.', STATE_NOT_ALLOWED: 'Trạng thái hiện tại không cho phép thao tác này.', COSTS_NOT_CONFIRMED: 'Cần xác nhận phí trước khi phát hành hướng dẫn thanh toán.',
  FULFILMENT_DETAILS_INCOMPLETE: 'Cần ghi địa chỉ giao nhận trước khi tiếp tục.', ORDER_CANCELLED: 'Đơn hàng đã huỷ.', RFQ_CLOSED: 'Yêu cầu báo giá đã đóng.', INCOMPLETE_EVIDENCE: 'Cần đủ bằng chứng chấp nhận (kênh, thời điểm, tham chiếu).',
  FRESH_ACCEPTANCE_REQUIRED: 'Cần khách chấp nhận lại báo giá mới nhất.', PRODUCT_UNAVAILABLE: 'Có sản phẩm không còn khả dụng trong danh mục.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không đúng.', RATE_LIMITED: 'Thử quá nhiều lần. Vui lòng đợi 15 phút.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn.', FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  VERSION_CONFLICT: 'Dữ liệu đã được người khác cập nhật. Hãy tải lại trang.', VALIDATION_FAILED: 'Dữ liệu không hợp lệ.',
  NOT_FOUND: 'Không tìm thấy.', DUPLICATE: 'Giá trị bị trùng (ví dụ slug đã tồn tại).', REFERENCE_CONFLICT: 'Dữ liệu liên kết không hợp lệ hoặc đang được sử dụng.',
  DEV_MANAGED: 'Dữ liệu danh mục dùng chung do bộ phận kỹ thuật quản lý, không chỉnh sửa tại Quản trị.', PUBLISHING_MANAGED: 'Nội dung/ảnh của bài do Publishing Agent tạo chỉ được đổi qua Publishing API.',
  UPLOAD_NOT_FOUND: 'Không tìm thấy tệp đã tải lên.', UPLOAD_INCOMPLETE: 'Tệp tải lên chưa đủ các phần. Hãy tải lại.', BUNDLE_INVALID: 'Tệp dữ liệu không đúng định dạng.', BUNDLE_TOO_LARGE: 'Tệp dữ liệu quá lớn.',
  BUNDLE_HAS_NO_IMAGES: 'Tệp dữ liệu không có danh sách ảnh.', NOT_LATEST_BATCH: 'Chỉ có thể hoàn tác lượt nhập gần nhất.', IDENTITY_BLOCKED: 'Mã đang bị giữ do xung đột định danh, không thể tạo ngoại lệ.', CATALOGUE_NOT_READY: 'Danh mục hãng chưa sẵn sàng trên môi trường này.',
  METHOD_NOT_ALLOWED: 'Thao tác không được hỗ trợ.', LAST_ADMIN: 'Không thể vô hiệu hóa hoặc hạ quyền Quản trị viên cuối cùng.',
  PRICE_REQUIRED: 'Sản phẩm cần có giá trước khi kích hoạt.', IMAGE_REQUIRED: 'Sản phẩm cần có ảnh chính trước khi kích hoạt.', SALE_PRICE_INVALID: 'Giá khuyến mãi phải nhỏ hơn giá niêm yết.', ADMIN_API_NOT_CONFIGURED: 'Dịch vụ quản trị chưa được cấu hình.',
}
export const errorText = (error: unknown, labels: Record<string, string> = {}) => {
  if (!(error instanceof ApiError)) return 'Không thể kết nối. Vui lòng thử lại.'
  const base = ERROR_TEXT[error.code] ?? `Lỗi (${error.code}).`
  const named = error.fields.map((name) => labels[name] ?? name)
  return named.length ? `${base} Kiểm tra: ${named.join(', ')}.` : base
}

// ---- commerce v1 inbox (dpg_commerce) + dashboard (dedicated function handlers) ----
export type Money = number | null
export type SalesKind = 'orders' | 'quotes'
export type SalesStatus = 'new' | 'processing' | 'done' | 'cancelled'
export type SalesRow = { id: number; code: string; status: SalesStatus; customer_name: string; customer_phone: string; total_vnd?: Money; line_count: number; assigned_to: number | null; created_at: string; updated_at: string }
export type SalesLine = { line_no: number; product_id: number; sku: string; product_name: string; brand: string | null; quantity: number; regular_vnd?: Money; unit_selling_vnd: Money; unit_voucher_vnd?: Money; line_subtotal_vnd?: Money; line_voucher_vnd?: Money; reason?: string }
export type SalesDetail = SalesRow & { customer_email: string | null; note: string | null; staff_note: string | null; version: number; delivery_address?: string; subtotal_vnd?: Money; voucher_vnd?: Money; assigned_name: string | null; lines: SalesLine[]; events: { actor: string; action: string; from_status: string | null; to_status: string | null; at: string }[] }
export type Dashboard = {
  scope: 'all' | 'own'
  stats: { new_orders: number; new_quotes: number; processing_orders: number; processing_quotes: number; total_products: number | null; active_products: number | null }
  new_orders: { id: number; code: string; customer_name: string; customer_phone: string; total_vnd: Money; line_count: number; created_at: string }[]
  new_quotes: { id: number; code: string; customer_name: string; customer_phone: string; line_count: number; created_at: string }[]
}
export const commerce = {
  assignees: () => request<{ items: { id: number; name: string; role: string }[] }>('GET', '/assignees').then((r) => r.items),
  dashboard: () => request<Dashboard>('GET', '/dashboard'),
  list: (kind: SalesKind, params: Record<string, string | number>) => request<{ items: SalesRow[]; total: number; counts: Record<SalesStatus, number> }>('POST', `/sales/${kind}/list`, Object.fromEntries(Object.entries(params).filter(([, v]) => v !== ''))),   // POST body: search terms (phones) never go in a URL
  get: (kind: SalesKind, id: number) => request<SalesDetail>('GET', `/sales/${kind}/${id}`),
  setStatus: (kind: SalesKind, id: number, status: Exclude<SalesStatus, 'new'>, expected_version: number, note?: string) => request<SalesDetail>('POST', `/sales/${kind}/${id}/status`, { status, expected_version, ...(note ? { note } : {}) }),
  setNote: (kind: SalesKind, id: number, note: string, expected_version: number) => request<SalesDetail>('POST', `/sales/${kind}/${id}/note`, { note, expected_version }),
  assign: (kind: SalesKind, id: number, user_id: number | null, expected_version: number) => request<SalesDetail>('POST', `/sales/${kind}/${id}/assign`, { user_id, expected_version }),
}

// ---- Project CA (#618): manufacturer-first catalogue (dpg_catalog), admin only ----
export type CatStage = 'official-toto' | 'official-inax' | 'legacy-merge' | 'dpg-images' | 'media-selection'
export type CatSummary = {
  readiness: { brand: string; grp: string; skus: number; ready_skus: number; cards: number; ready_cards: number }[]
  eligibility: { can_list: number; can_buy: number; can_quote: number; can_index: number; via_exception: number; identity_blocked: number }
  exceptions: { kind: string; state: string; n: number }[]
  prices: { status: string; n: number }[]
  media: { reason: string; status: string; source: string; n: number }[]
  batches: { id: number; label: string; state: string; created_at: string; changes: number }[]
  eligibility_exceptions: { active: number; revoked: number }
  uploads: { upload_id: string; chunks: number; total: number; started: string }[]
}
export type CatException = { id: number; kind: string; subject: string; detail: Record<string, unknown>; revision: string; state: 'open' | 'resolved' | 'accepted' }
export type CatEligibility = { id: number; sku_id: number; mfr_code: string; permits: string[]; reviewer: string; reason: string; evidence_url: string; status: 'active' | 'revoked'; created_at: string }
export type CatOption = {
  sku_id: number; product_id: number; mfr_code: string; option_label: string | null; type48: string | null; status: string;
  data_ready: boolean; priced: boolean; media_any: boolean; specs_any: boolean; essentials_ok: boolean;
  identity_blocked: boolean; can_list: boolean; can_buy: boolean; can_quote: boolean; can_index: boolean;
  via_exception: boolean; aliases: string[];
}
export const catalogue = {
  option: (brand: string, code: string) =>
    request<{ items: CatOption[]; held_code: boolean }>('GET', `/catalogue/options?${new URLSearchParams({ brand, code })}`),
  summary: () => request<CatSummary>('GET', '/catalogue/summary'),
  exceptions: (params: { kind?: string; state?: string; page?: number }) => {
    const search = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') search.set(k, String(v))
    return request<{ items: CatException[]; total: number; page: number; limit: number }>('GET', `/catalogue/exceptions?${search}`)
  },
  setExceptionState: (entry: CatException, state: CatException['state']) => request<CatException>('POST', '/catalogue/exceptions/state', { id: entry.id, state, expected_revision: entry.revision }),
  eligibility: () => request<{ items: CatEligibility[] }>('GET', '/catalogue/eligibility').then((r) => r.items),
  createEligibility: (input: { sku_id: number; permits: string[]; reason: string; evidence_url: string }) => request<CatEligibility>('POST', '/catalogue/eligibility', input),
  revokeEligibility: (id: number) => request<{ id: number; status: string }>('POST', '/catalogue/eligibility/revoke', { id }),
  uploadChunk: (input: { upload_id: string; seq: number; total: number; payload: string }) => request<{ received: number; total: number }>('POST', '/catalogue/uploads', input),
  discardUpload: (upload_id: string) => request<{ deleted: number }>('POST', '/catalogue/uploads/discard', { upload_id }),
  run: (input: { stage: CatStage; upload_id?: string; slice?: number }) => request<{ stage: CatStage; slice: number | null; batch_id: string | null; changes: number; ms: number }>('POST', '/catalogue/batches/run', input),
  rollback: (batch_id: number) => request<{ batch_id: number; state: string }>('POST', '/catalogue/batches/rollback', { batch_id }),
}
/** Base64 characters per upload chunk: a multiple of 4 and below the API cap of 600,000 characters. */
export const UPLOAD_CHUNK = 400_000
export const toBase64 = (bytes: Uint8Array): string => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }

// ---- #704 transaction operations on dpg_txn (orders, quote versions, change requests) ----
export type TxnLine = { sku: string; code?: string; brand?: string; name?: string; finish?: string; qty: number; unitSellingVnd?: number; unitVnd?: number; desiredUnitVnd?: number }
export type TxnFees = { state: 'none' | 'pending' | 'confirmed'; vnd?: number }
export type TxnChange = { ref: string; kind: 'cancel' | 'change'; state: string; message?: string; createdAt: string; proposal?: { lines: TxnLine[]; netVnd: number; fees: TxnFees; payableVnd: number | null; termsDigest: string } }
export type TxnOrderRow = { code: string; status: SalesStatus; version: number; origin: 'retail' | 'quote'; customerName: string; customerPhone: string; netVnd: number; fees: string; payment: string; fulfilment: string; openChangeRequests: number; createdAt: string }
export type TxnOrder = {
  code: string; status: SalesStatus; version: number; origin: 'retail' | 'quote'; revision: number; lines: TxnLine[]; merchandiseVnd: number; voucherVnd: number; discountVnd: number; netVnd: number; fees: TxnFees; payableVnd: number | null
  payment: string; fulfilment: string; paymentInstruction?: { method: string; issuedAt: string }; transferInstruction?: { id: string; issuedAt: string }; contact: { name: string; phone: string; email?: string; address?: string; note?: string }
  payments: { method: string; amountVnd: number; proofRef: string; at: string }[]; fulfilments: { state: string; note?: string; at: string }[]; requests: TxnChange[]
  staffHistory: { kind: string; customerVisible: boolean; actor: string; detail?: string; at: string }[]; createdAt: string; updatedAt: string
}
export type TxnVersion = { version: number; state: string; issuedAt: string; expiresAt?: string; lines: TxnLine[]; subtotalVnd: number; discountVnd: number; fees: TxnFees; totalVnd: number; terms: string }
export type TxnRfqRow = { code: string; status: SalesStatus; version: number; customerName: string; customerPhone: string; lineCount: number; createdAt: string }
export type TxnRfq = { code: string; status: SalesStatus; version: number; contact: { name: string; phone: string; email?: string; note?: string }; lines: TxnLine[]; versions: TxnVersion[]; offer: string; orderCode?: string; history: { kind: string; actor: string; detail?: string; at: string }[]; createdAt: string }
type Page<T> = { items: T[]; total: number; page: number; limit: number }
export const txn = {
  orders: (p: { status?: string; page: number; limit: number }) => request<Page<TxnOrderRow>>('POST', '/txn/orders/list', p),
  order: (code: string) => request<TxnOrder>('GET', `/txn/orders/${code}`),
  orderAction: (code: string, action: string, body: Row) => request<Row>('POST', `/txn/orders/${code}/${action}`, body),
  resolveChange: (code: string, ref: string, body: Row) => request<Row>('POST', `/txn/orders/${code}/change-requests/${ref}/resolve`, body),
  rfqs: (p: { status?: string; page: number; limit: number }) => request<Page<TxnRfqRow>>('POST', '/rfqs/list', p),
  rfq: (code: string) => request<TxnRfq>('GET', `/rfqs/${code}`),
  rfqStatus: (code: string, status: string, version: number) => request<Row>('POST', `/rfqs/${code}/status`, { status, version }),
  rfqNote: (code: string, note: string, version: number) => request<Row>('POST', `/rfqs/${code}/note`, { note, version }),
  issueVersion: (code: string, body: Row) => request<Row>('POST', `/txn/rfqs/${code}/versions`, body),
  withdrawVersion: (code: string, version: number, body: Row) => request<Row>('POST', `/txn/rfqs/${code}/versions/${version}/withdraw`, body),
  externalAcceptance: (code: string, body: Row) => request<Row>('POST', `/txn/rfqs/${code}/external-acceptance`, body),
  rfqEvent: (code: string, body: Row) => request<Row>('POST', `/txn/rfqs/${code}/events`, body),
}
