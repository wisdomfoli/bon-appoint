import type { Discount, PaymentInput, PaymentPart } from './types.ts'

export const lineTotal = (price: number, qty: number) => Math.round((price * qty) / 1000)

const discountOn = (amount: number, d?: Discount | null) =>
  !d ? 0 : Math.min(amount, d.kind === 'amount' ? d.value : Math.round(amount * (d.value / 10000)))

/**
 * Montants d'une commande. Une remise sur le total est répartie entre les lignes (`share`)
 * pour que la taxe de chaque taux porte sur ce qui est vraiment payé.
 */
export function priceOrder(lines: { price: number; qty: number; discount?: Discount | null }[], discount?: Discount | null) {
  const priced = lines.map((l) => {
    const gross = lineTotal(l.price, l.qty)
    const off = discountOn(gross, l.discount)
    return { discount: off, net: gross - off }
  })
  const subtotal = priced.reduce((sum, l) => sum + l.net, 0)
  const off = discountOn(subtotal, discount)
  let before = 0
  const upTo = (amount: number) => (subtotal ? Math.round((off / subtotal) * amount) : 0)
  return {
    subtotal,
    discount: off,
    total: subtotal - off,
    lines: priced.map((l) => {
      const share = upTo(before + l.net) - upTo(before)
      before += l.net
      return { discount: l.discount, share, total: l.net - share }
    }),
  }
}

/** Répartit le total entre les moyens de paiement. Seules les espèces données en trop se rendent. */
export function settle(total: number, parts: PaymentInput[]): { payments: PaymentPart[]; change: number; error?: string } {
  const given = parts.reduce((sum, p) => sum + (p.amount ?? 0), 0)
  const rest = Math.max(0, total - given)
  const open = parts.some((p) => p.amount === undefined)
  const change = Math.max(0, given - total)
  const cash = parts.find((p) => p.method === 'especes')?.amount ?? 0
  return {
    change,
    payments: parts
      .map((p) => ({ method: p.method, amount: (p.amount ?? rest) - (p.method === 'especes' ? change : 0) }))
      .filter((p) => p.amount > 0),
    error: rest && !open
      ? 'Le montant reçu est inférieur au total.'
      : change > cash
        ? 'Les montants dépassent le total. Seules les espèces se rendent.'
        : undefined,
  }
}

/** Taxe contenue dans des montants TTC, regroupée par taux. */
export function taxBreakdown(lines: { tax: number; total: number }[]) {
  const byRate = new Map<number, number>()
  for (const l of lines) byRate.set(l.tax, (byRate.get(l.tax) ?? 0) + l.total)
  return [...byRate]
    .sort(([a], [b]) => a - b)
    .map(([rate, gross]) => {
      const net = Math.round((gross * 10000) / (10000 + rate))
      return { rate, net, tax: gross - net }
    })
}
