import { FilePdfIcon, PrinterIcon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { taxBreakdown } from '../shared/money.ts'
import type { Sale } from '../shared/types.ts'
import { imageUrl } from './images.ts'
import { dateTime, money, PAYMENT_NAMES, percent, qtyUnit } from './format.ts'

type Format = 'a4' | 'rouleau'

export const isCancelled = (sale: Sale) => !!sale.refundedBy && sale.lines.every((l) => l.returned >= l.qty)

function Paper({ sale, format }: { sale: Sale; format: Format }) {
  const { issuer } = sale
  const fmt = (amount: number) => money(amount, issuer.currency)
  const discount = sale.lines.reduce((sum, l) => sum + l.share, 0)
  const change = sale.received - sale.total
  const taxes = taxBreakdown(sale.lines).filter((t) => t.rate > 0)
  return (
    <article className={`paper ${format}`}>
      <header>
        {issuer.logo && <img src={imageUrl({ image: issuer.logo, name: '' })} alt="" />}
        <h3>{issuer.name}</h3>
        {issuer.address && <p>{issuer.address}</p>}
        {issuer.phone && <p>Tél. {issuer.phone}</p>}
        {issuer.taxId && <p>N° fiscal {issuer.taxId}</p>}
      </header>
      <div className="meta">
        <p>
          <b>
            {sale.number ? `${sale.kind === 'avoir' ? 'Avoir' : 'Facture'} ${sale.number}` : `Ticket provisoire ${sale.offline}`}
          </b>
        </p>
        {sale.number && sale.offline && <p>Ticket provisoire {sale.offline}</p>}
        <p>{dateTime(sale.paidAt, issuer.timeZone)}</p>
        {sale.refundOf && <p>Sur la facture {sale.refundOf}</p>}
        {sale.refundedBy && <p>{isCancelled(sale) ? 'Annulée par' : 'Retour partiel :'} {sale.refundedBy}</p>}
        {sale.kind === 'avoir' && sale.note && <p>Motif : {sale.note}</p>}
        {sale.seller && <p>Servi par {sale.seller}</p>}
        {sale.customer && <p>Client : {sale.customer}</p>}
        {sale.label && sale.label !== sale.customer && <p>{sale.label}</p>}
      </div>
      <table>
        <thead>
          <tr>
            <th>Article</th>
            <th>Qté</th>
            <th>Prix</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l, i) => (
            <tr key={i}>
              <td>
                {l.name}
                {l.discount !== 0 && <small>Remise {fmt(-l.discount)}</small>}
              </td>
              <td>{qtyUnit(l.qty, l.unit)}</td>
              <td>{fmt(l.price)}</td>
              <td>{fmt(l.total + l.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl>
        {discount !== 0 && (
          <>
            <div>
              <dt>Sous-total</dt>
              <dd>{fmt(sale.total + discount)}</dd>
            </div>
            <div>
              <dt>Remise</dt>
              <dd>{fmt(-discount)}</dd>
            </div>
          </>
        )}
        <div className="total">
          <dt>Total{taxes.length > 0 && ' TTC'}</dt>
          <dd>{fmt(sale.total)}</dd>
        </div>
        {taxes.map((t) => (
          <div key={t.rate}>
            <dt>
              Dont TVA {percent(t.rate)} sur {fmt(t.net)} HT
            </dt>
            <dd>{fmt(t.tax)}</dd>
          </div>
        ))}
        {sale.payments.map((p) => (
          <div key={p.method}>
            <dt>
              {p.method === 'credit'
                ? sale.kind === 'avoir' ? 'Déduit du crédit' : 'Reste dû, à crédit'
                : `${sale.kind === 'avoir' ? 'Rendu' : 'Payé'} : ${PAYMENT_NAMES[p.method]}`}
            </dt>
            <dd>{fmt(p.amount)}</dd>
          </div>
        ))}
        {change > 0 && (
          <div>
            <dt>Reçu {fmt((sale.payments.find((p) => p.method === 'especes')?.amount ?? 0) + change)}, rendu</dt>
            <dd>{fmt(change)}</dd>
          </div>
        )}
      </dl>
      {issuer.footer && <footer>{issuer.footer}</footer>}
    </article>
  )
}

export function Invoice({ sale, children }: { sale: Sale; children?: ReactNode }) {
  const [printing, setPrinting] = useState<Format | null>(null)
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(null)
    window.addEventListener('afterprint', done)
    let cancelled = false
    // Sans cette attente, le logo peut manquer sur le papier.
    void Promise.allSettled([...document.querySelectorAll<HTMLImageElement>('.print img')].map((img) => img.decode())).then(
      () => cancelled || window.print(),
    )
    return () => {
      cancelled = true
      window.removeEventListener('afterprint', done)
    }
  }, [printing])

  return (
    <>
      <Paper sale={sale} format="rouleau" />
      <div className="actions">
        <button onClick={() => setPrinting('rouleau')}>
          <PrinterIcon aria-hidden /> Imprimer le ticket
        </button>
        <button onClick={() => setPrinting('a4')}>
          <FilePdfIcon aria-hidden /> Imprimer en A4 ou PDF
        </button>
        {children}
      </div>
      {printing && createPortal(<div className="print"><Paper sale={sale} format={printing} /></div>, document.body)}
    </>
  )
}
