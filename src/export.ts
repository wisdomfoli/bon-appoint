import { taxBreakdown } from '../shared/money.ts'
import type { Sale } from '../shared/types.ts'
import { input, moneyFactor, PAYMENT_NAMES } from './format.ts'

const HEAD = ['Numéro', 'Type', 'Date', 'Heure', 'Client ou commande', 'Vendeur', 'Paiement', 'Remise', 'Total HT', 'TVA', 'Total TTC']

/** Texte saisi à la main : l'apostrophe empêche Excel de lire « =… » comme une formule. */
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`

/** Fichier lu directement par Excel en français : point-virgule, virgule décimale, accents. */
export function salesCsv(sales: Sale[]): string {
  const rows = sales.toReversed().map((s) => {
    const amount = (value: number) => input(value, moneyFactor(s.issuer.currency))
    const net = taxBreakdown(s.lines).reduce((sum, t) => sum + t.net, 0)
    const paidAt = new Date(s.paidAt)
    const { timeZone } = s.issuer
    return [
      s.number,
      s.kind === 'avoir' ? 'Avoir' : 'Facture',
      paidAt.toLocaleDateString('fr', { timeZone }),
      paidAt.toLocaleTimeString('fr', { timeZone, timeStyle: 'short' }),
      cell(s.customer || s.label),
      cell(s.seller),
      PAYMENT_NAMES[s.payment],
      amount(s.lines.reduce((sum, l) => sum + l.discount + l.share, 0)),
      amount(net),
      amount(s.total - net),
      amount(s.total),
    ].join(';')
  })
  return `\ufeff${[HEAD.join(';'), ...rows].join('\r\n')}\r\n`
}

export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Articles qui rapportent le plus, avoirs déduits. */
export function bestSellers(sales: Sale[]) {
  const items = new Map<string, { name: string; unit: string; qty: number; total: number }>()
  for (const l of sales.flatMap((s) => s.lines)) {
    const known = items.get(l.name) ?? { name: l.name, unit: l.unit, qty: 0, total: 0 }
    items.set(l.name, { ...known, qty: known.qty + l.qty, total: known.total + l.total })
  }
  return [...items.values()].filter((i) => i.total > 0).sort((a, b) => b.total - a.total).slice(0, 5)
}
