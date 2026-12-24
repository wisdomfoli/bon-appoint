export const lineTotal = (price: number, qty: number) => Math.round((price * qty) / 1000)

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
