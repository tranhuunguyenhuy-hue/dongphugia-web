/* Local review rules applied to explicitly synthetic lines only. */
(() => {
  function voucherOffered(line) {
    return line.voucherAllowed && (!(line.old > line.price) || line.stack === true)
  }

  function summarize(lines, model) {
    const selected = lines.filter(line => line.selected)
    const orderEligible = selected.length > 0 && selected.every(line =>
      line.buy && model.validPrice(line.price) && model.validQty(line.quantity))
    const quotable = selected.length > 0 && selected.every(line => line.quote && model.validQty(line.quantity))
    if (!orderEligible) return {
      selected: selected.length, merchandise: 0, services: 0, voucher: 0,
      orderable: false, quotable, total: null, invalidVoucher: false, invalidService: false,
    }

    let merchandise = 0, services = 0, invalidService = false, invalidVoucher = false
    const programs = new Map()
    for (const line of selected) {
      merchandise += line.price * line.quantity
      const fee = model.fee(line)
      if (fee === null) invalidService = true
      else services += fee * line.quantity

      if (!voucherOffered(line)) continue
      const program = line.brand + '|' + line.sku
      const eligible = (programs.get(program)?.eligible ?? 0) + line.price * line.quantity
      if (!Number.isSafeInteger(line.voucher) || line.voucher < 0 ||
        (programs.has(program) && programs.get(program).amount !== line.voucher)) invalidVoucher = true
      programs.set(program, { amount: line.voucher, eligible })
    }
    let voucher = 0
    for (const program of programs.values()) {
      if (program.amount >= program.eligible) invalidVoucher = true
      if (Number.isSafeInteger(program.amount) && program.amount > 0) voucher += program.amount
    }
    const total = merchandise + services - voucher
    const orderable = !invalidVoucher && !invalidService && Number.isSafeInteger(total) && total > 0
    return {
      selected: selected.length, merchandise, services, voucher, invalidVoucher,
      invalidService, orderable, quotable, total: orderable ? total : null,
    }
  }

  globalThis.P05Commerce = Object.freeze({ voucherOffered, summarize })
})()
