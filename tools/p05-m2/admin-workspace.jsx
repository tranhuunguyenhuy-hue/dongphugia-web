'use client'

import React, { useState, useSyncExternalStore } from 'react'
import { Button, ConfigProvider, Input, Modal, Select, Table, Tag } from 'antd'
import viVN from 'antd/locale/vi_VN'
import adapter from './generated/theme.json'
import { can } from './permissions'
import { initialOrders, transition, visibleOrders } from './operations.mjs'

const catalogue = [
  { id: '716/5245', name: 'Vòi lavabo TOTO', sku: 'TLG03308BB', state: 'Công khai trong biên bản TEST',
    detail: 'Pilot50 · Product716 / SKU5245 · giá hợp lệ theo biên bản, số tiền chưa truy xuất · nhãn hoàn thiện chưa xác minh.' },
  { id: '704/BBR', name: 'Vòi lavabo TOTO', sku: 'TLG01309BB#BBR', state: 'Chỉ báo giá trong biên bản TEST',
    detail: 'Pilot50 · Product704 · ảnh tham chiếu chung, chưa xác minh cho hoàn thiện riêng.' },
  { id: 'exception/held', name: 'Ngoại lệ nhận diện', sku: 'CS767CRW25#XW', state: 'Held · Identity blocked',
    detail: 'Biên bản đối chứng #623/7454550807 · không list, buy, quote hoặc exact lookup. Không hỗ trợ kích hoạt tại đây.' },
]
const tabs = [['catalogue', 'Catalogue'], ['content', 'Nội dung'], ['orders', 'Đơn hàng'], ['quotes', 'Báo giá']]
const fixtures = [
  { value: 'admin', label: 'Quản trị viên · mẫu' },
  { value: 'sale_manager', label: 'Quản lý bán hàng · mẫu' },
  { value: 'sale', label: 'Bán hàng được phân công · mẫu' },
  { value: 'guest', label: 'Phiên chưa xác thực · mẫu' },
]

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'
function subscribeToMotionPreference(onChange) {
  const media = window.matchMedia(reducedMotionQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
const readMotionPreference = () => window.matchMedia(reducedMotionQuery).matches
const serverMotionPreference = () => false

export default function AdminWorkspace() {
  const reducedMotion = useSyncExternalStore(subscribeToMotionPreference, readMotionPreference, serverMotionPreference)
  const theme = reducedMotion ? { ...adapter.theme, token: { ...adapter.theme.token, motion: false } } : adapter.theme
  const [role, setRole] = useState('admin')
  const [tab, setTab] = useState('catalogue')
  const [query, setQuery] = useState('')
  const [orders, setOrders] = useState(initialOrders)
  const [selected, setSelected] = useState(null)
  const [notice, setNotice] = useState('')
  const staff = { role, id: role === 'sale' ? 2 : 1 }

  const canRead = tab === 'catalogue' ? can(role, 'catalogue:read') :
    tab === 'orders' ? can(role, 'orders:read') || can(role, 'orders:read_assigned') : role !== 'guest'
  const records = !canRead ? [] : tab === 'catalogue' ? catalogue : tab === 'orders' ? visibleOrders(orders, staff) : []
  const filtered = records.filter(row => (row.sku + ' ' + row.name).toLowerCase().includes(query.trim().toLowerCase()))
  const live = tab === 'orders' && selected ? visibleOrders(orders, staff).find(row => row.id === selected.id) : null

  function applyStatus(next, version) {
    const result = transition(orders, staff, selected.id, next, version)
    setNotice(result.message)
    if (result.ok) {
      setOrders(result.rows)
      setSelected(result.rows.find(row => row.id === selected.id))
    }
  }

  const columns = [
    { title: 'Bản ghi', dataIndex: 'name' },
    { title: 'SKU', dataIndex: 'sku' },
    { title: 'Trạng thái', dataIndex: 'state', render: value => <Tag>{value}</Tag> },
    { title: 'Thao tác', key: 'detail', render: (_, record) => (
      <Button type="link" onClick={() => {setSelected({ ...record }); setNotice('')}}>Xem chi tiết</Button>
    ) },
  ]

  return (
    <ConfigProvider prefixCls="cl06" iconPrefixCls="cl06-icon" locale={viVN} theme={theme}>
      <div className="dpg-v1-admin" data-p05-admin>
        <header><strong>Đông Phú Gia · Admin</strong><a href="/patterns/home/index.html">Prototype M2</a></header>
        <main>
          <p className="muted">Preview · CL06/CL07 · phiên thao tác mô phỏng</p>
          <h1>Quản trị vận hành</h1>
          <nav aria-label="Nhóm chức năng">
            {tabs.map(([key, label]) => (
              <Button key={key} aria-pressed={tab === key} onClick={() => {setTab(key); setSelected(null); setNotice('')}}>
                {label}
              </Button>
            ))}
          </nav>
          <section className="panel" aria-labelledby="p05-admin-title">
            <h2 id="p05-admin-title">{tabs.find(([key]) => tab === key)[1]}</h2>
            <div className="toolbar">
              <label>Tìm trong bản ghi mẫu<Input type="search" placeholder="Tìm mã hoặc tên" value={query} onChange={event => setQuery(event.target.value)}/></label>
              <label>Phiên kiểm thử<Select aria-label="Phiên kiểm thử" options={fixtures} value={role}
                onChange={next => {setRole(next); setSelected(null); setNotice('')}}/></label>
            </div>
            {canRead ? <div className="scroll" aria-live="polite"><Table rowKey="id" pagination={false} size="small" columns={columns} dataSource={filtered}
              locale={{ emptyText: 'Không có bản ghi trong phạm vi M2' }}/></div> : <p role="status">Phiên này không có quyền xem.</p>}
          </section>
          <p className="muted">Chi tiết CA theo biên bản TEST. Thay đổi trạng thái và lịch sử bên dưới chỉ ở bộ nhớ của phiên mô phỏng.</p>
        </main>
        <Modal title="Chi tiết bản ghi" open={Boolean(selected && canRead)} onCancel={() => setSelected(null)}
          footer={<Button onClick={() => setSelected(null)}>Đóng</Button>} destroyOnHidden>
          {selected && <div>
            <p><strong>{selected.sku}</strong> · {selected.state}</p>
            <p>{selected.detail}</p>
            {live && <>
              <p>Phiên bản {selected.version}</p>
              <Button disabled={!can(role, 'orders:update_status')} onClick={() => applyStatus('processing', selected.version)}>Bắt đầu xử lý</Button>
              <Button disabled={!can(role, 'orders:update_status')} onClick={() => applyStatus('done', selected.version)}>Hoàn tất</Button>
              <Button disabled={!can(role, 'orders:update_status')} onClick={() => applyStatus('done', selected.version - 1)}>Kiểm thử bản cũ</Button>
              <p role="status">{notice}</p>
              <h3>Lịch sử thao tác mẫu</h3>
              <ul>{live.audit.map(event => <li key={event.version}>{event.actor} · {event.from} → {event.to} · v{event.version}</li>)}</ul>
            </>}
          </div>}
        </Modal>
      </div>
    </ConfigProvider>
  )
}
