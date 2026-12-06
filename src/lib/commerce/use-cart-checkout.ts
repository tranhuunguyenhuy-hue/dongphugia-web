'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useCommerceCart } from './cart-store'
import { attemptKey, attemptSurelyNotWritten, checkCart, forgetAttempt, saveReceipt, submitOrder, submitQuote, type CartCheck, type CheckedLine, type Contact } from './client'

const PHONE = /^(?:\+84|84|0)(?:3|5|7|8|9)\d{8}$/
const EMPTY: Contact = { customerName: '', customerPhone: '', customerEmail: '', deliveryAddress: '', note: '' }

export function useCartCheckout() {
    const router = useRouter()
    const { lines, setQuantity, remove, removeMany } = useCommerceCart()
    const [check, setCheck] = useState<(CartCheck & { signature: string }) | null>(null)
    const [checkFailed, setCheckFailed] = useState(false)
    const [loading, setLoading] = useState(false)
    const [contact, setContact] = useState<Contact>(EMPTY)
    const [error, setError] = useState<string | null>(null)
    const [priceNotice, setPriceNotice] = useState(false)
    const [busy, setBusy] = useState<'order' | 'quote' | null>(null)
    const submitting = useRef(false)
    const checkSeq = useRef(0)
    const signature = useMemo(() => JSON.stringify(lines.map(l => [l.productId, l.quantity])), [lines])

    // Only the LATEST check may update the screen (fast qty/remove clicks fire several): an older, slower answer is dropped.
    const refresh = useCallback(async () => {
        const seq = ++checkSeq.current
        if (lines.length === 0) { setCheck(null); setCheckFailed(false); setLoading(false); return }
        setLoading(true)
        const result = await checkCart(lines)
        if (seq !== checkSeq.current) return
        setLoading(false)
        if (result.ok) { setCheck({ lines: result.lines, order: result.order, quoteCount: result.quoteCount, unavailableCount: result.unavailableCount, signature }); setCheckFailed(false); setError(null) }
        else { setCheckFailed(true); setError(result.error) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature])
    useEffect(() => { void refresh() }, [refresh])

    // The snapshot is trusted only while it describes EXACTLY the cart on screen; otherwise nothing can be submitted and nothing is silently re-priced.
    const fresh = check !== null && check.signature === signature && !loading
    const byId = useMemo(() => new Map<number, CheckedLine>((check?.lines ?? []).map(line => [line.productId, line])), [check])
    const orderLines = lines.filter(l => byId.get(l.productId)?.mode === 'order')
    const quoteLines = lines.filter(l => byId.get(l.productId)?.mode === 'quote')
    const unavailable = lines.filter(l => byId.get(l.productId)?.mode === 'unavailable')
    const set = (name: keyof Contact) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setContact(c => ({ ...c, [name]: event.target.value }))
    const phoneBad = contact.customerPhone.length > 0 && !PHONE.test(contact.customerPhone.replace(/[\s().-]/g, ''))

    async function send(kind: 'order' | 'quote') {
        if (submitting.current || !check || !fresh) return
        const group = kind === 'order' ? orderLines : quoteLines
        if (group.length === 0) return
        if (contact.customerName.trim().length < 2) return setError('Vui lòng nhập họ tên.')
        if (!PHONE.test(contact.customerPhone.replace(/[\s().-]/g, ''))) return setError('Vui lòng nhập số điện thoại di động Việt Nam hợp lệ.')
        if (kind === 'order' && contact.deliveryAddress.trim().length < 5) return setError('Vui lòng nhập địa chỉ giao hàng.')
        submitting.current = true; setBusy(kind); setError(null); setPriceNotice(false)
        const payload = { kind, contact, lines: group.map(l => [l.productId, l.quantity]), expected: kind === 'order' ? check.order.totalVnd : 0 }
        const attempt = await attemptKey(kind, payload)
        const result = kind === 'order'
            ? await submitOrder(contact, group, check.order.totalVnd, attempt.key)
            : await submitQuote(contact, group, attempt.key)
        submitting.current = false; setBusy(null)
        if (result.ok) {
            forgetAttempt(attempt.storageKey)
            saveReceipt({ kind, code: result.code, status: result.status, totalVnd: result.totalVnd, subtotalVnd: result.subtotalVnd, voucherVnd: result.voucherVnd, lineCount: result.lineCount, at: Date.now() })
            removeMany(group.map(l => l.productId))
            router.push('/dat-hang-thanh-cong')
            return
        }
        if (result.code === 'PRICE_CHANGED') { setPriceNotice(true); await refresh() }
        else if (result.code === 'ITEMS_NOT_ORDERABLE' || result.code === 'PRODUCT_UNAVAILABLE') await refresh()
        // Keep the key whenever the write MAY have happened (network, 5xx, 429, odd response): the retry then replays the same receipt instead of creating a second record.
        if (attemptSurelyNotWritten(result)) forgetAttempt(attempt.storageKey)
        setError(result.error)
    }

    return {
        lines, setQuantity, remove, removeMany, check, checkFailed, loading, contact, error, priceNotice,
        busy, refresh, fresh, byId, orderLines, quoteLines, unavailable, set, phoneBad, send,
    }
}
