import { can } from './permissions.ts'

export const initialOrders = [
  { id: 'M2-ORDER-A', name: 'Đơn mô phỏng · được phân công', sku: 'M2-TAP#A', owner: 2,
    detail: 'Chờ xác nhận chi phí và thanh toán.', version: 1, state: 'new', audit: [] },
  { id: 'M2-ORDER-B', name: 'Đơn mô phỏng · nhân viên khác', sku: 'M2-TAP#B', owner: 3,
    detail: 'Chờ xác nhận chi phí và thanh toán.', version: 1, state: 'new', audit: [] },
]

export function visibleOrders(records, actor) {
  return records.filter(row => can(actor.role, 'orders:read') ||
    (can(actor.role, 'orders:read_assigned') && row.owner === actor.id))
}

export function transition(records, actor, id, to, version) {
  const row = visibleOrders(records, actor).find(record => record.id === id)
  if (!row || !can(actor.role, 'orders:update_status')) return { ok: false, message: 'Phiên này không có quyền thao tác.' }
  if (row.version !== version) return { ok: false, message: 'Phiên bản đã cũ. Hãy đọc lại bản ghi.' }
  if (!((row.state === 'new' && to === 'processing') || (row.state === 'processing' && to === 'done'))) {
    return { ok: false, message: 'Chuyển trạng thái không hợp lệ.' }
  }
  const event = { actor: actor.role, from: row.state, to, version: row.version + 1 }
  const replacement = { ...row, state: to, version: event.version, audit: [...row.audit, event] }
  return { ok: true, rows: records.map(item => item === row ? replacement : item), message: 'Đã ghi lịch sử mô phỏng.' }
}
