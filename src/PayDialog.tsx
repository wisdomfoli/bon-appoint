import { ArrowsSplitIcon, CheckCircleIcon, WifiSlashIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { priceOrder, settle } from '../shared/money.ts'
import type { Customer, Drawer, Item, Payment, PaymentInput, Sale, Settings, Shortage } from '../shared/types.ts'
import { api, ApiError, message } from './api.ts'
import type { Cart } from './App.tsx'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { useDrawer } from './Drawers.tsx'
import { input, money, moneyFactor, parse, PAYMENT_NAMES, paymentsIn, qtyUnit } from './format.ts'
import { Invoice } from './Invoice.tsx'
import { keepSale } from './offline.ts'
import { PaymentLabel } from './Payments.tsx'

type Props = {
  settings: Settings
  items: Item[]
  customers: Customer[]
  drawers: Drawer[]
  seller: string
  cart: Cart
  total: number
  onPaid: (done: string) => Promise<void>
  onClose: () => void
}

export function PayDialog({ settings, items, customers, drawers, seller, cart, total, onPaid, onClose }: Props) {
  // Le même identifiant sert à chaque nouvel essai : le serveur ne facture qu'une fois.
  const [requestId] = useState(() => crypto.randomUUID())
  const [method, setMethod] = useState<Payment | 'partage'>('especes')
  const [customer, setCustomer] = useState(settings.type === 'restaurant' ? '' : cart.label)
  const factor = moneyFactor(settings.currency)
  const fmt = (amount: number) => money(amount, settings.currency)
  const [cash, setCash] = useState(input(total, factor))
  const [shares, setShares] = useState<Partial<Record<Payment, string>>>({})
  const { drawerId, field: drawerField } = useDrawer(drawers)
  const [shortages, setShortages] = useState<Shortage[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sale, setSale] = useState<Sale | null>(null)

  if (sale)
    return (
      <Dialog title={sale.number ? `Facture ${sale.number}` : `Ticket provisoire ${sale.offline}`} onClose={onClose}>
        {sale.number ? (
          <p className="paid">
            <CheckCircleIcon weight="fill" aria-hidden /> Paiement enregistré
          </p>
        ) : (
          <p className="paid waiting">
            <WifiSlashIcon aria-hidden /> Vente gardée sur cet appareil. Le numéro de facture arrivera avec la connexion.
          </p>
        )}
        {sale.received > sale.total && (
          <p className="display">
            À rendre <b>{fmt(sale.received - sale.total)}</b>
          </p>
        )}
        <Invoice sale={sale}>
          <button className="primary" autoFocus onClick={onClose}>
            Vente suivante
          </button>
        </Invoice>
      </Dialog>
    )

  const methods = paymentsIn(settings.timeZone)
  const filled = methods.filter((m) => shares[m]?.trim())
  const shared = filled.map((m) => ({ method: m, amount: parse(shares[m]!, factor) }))
  const received = parse(cash, factor)
  const unreadable = method === 'partage' ? !shared.length || shared.some((p) => p.amount === null) : method === 'especes' && received === null
  const payments: PaymentInput[] =
    method === 'partage'
      ? shared.map((p) => ({ ...p, amount: p.amount ?? 0 }))
      : method === 'especes'
        ? [{ method, amount: received ?? 0 }]
        : [{ method }]
  const settled = settle(total, payments)
  const given = payments.reduce((sum, p) => sum + (p.amount ?? 0), 0)
  const onCredit = settled.payments.some((p) => p.method === 'credit')
  const debt = customers.find((c) => c.name.toLocaleLowerCase('fr') === customer.trim().toLocaleLowerCase('fr'))?.owed ?? 0
  const missing = unreadable || !!settled.error || (onCredit && !customer.trim())
  const notes = [500, 1000, 2000, 5000, 10000].filter((n) => n > total)

  async function submit(allowShortage: boolean) {
    setBusy(true)
    setError('')
    const body = {
      requestId, orderId: cart.orderId, label: cart.label, customer: customer.trim(), payments, drawerId, lines: cart.lines,
      discount: cart.discount, allowShortage,
    }
    try {
      const paid = await api<Sale>('POST', '/sales', body).catch((err) => {
        if (err instanceof ApiError && err.offline) return sellOffline(body)
        throw err
      })
      setSale(paid)
      await onPaid(paid.number ? 'Vente enregistrée.' : 'Vente gardée sur cet appareil.')
    } catch (err) {
      setShortages((err instanceof ApiError && err.shortages) || [])
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  /** Sans connexion : la vente reste ici avec ses prix du moment, et le ticket porte une référence provisoire. */
  function sellOffline(body: { requestId: string; orderId?: number; label: string; customer: string }): Sale {
    const lines = cart.lines.map((l) => {
      const { name, unit, price, tax } = items.find((i) => i.id === l.itemId)!
      return { ...l, sold: { name, unit, price, tax } }
    })
    const offline = { ref: requestId.slice(0, 8).toUpperCase(), paidAt: new Date().toISOString(), seller }
    keepSale({ body: { ...body, lines, offline } as Parameters<typeof keepSale>[0]['body'], total, currency: settings.currency })
    const priced = priceOrder(lines.map((l) => ({ ...l, price: l.sold.price })), cart.discount)
    return {
      id: 0, kind: 'facture', number: '', label: body.label, customer: body.customer, payments: settled.payments, received: total + settled.change,
      total, paidAt: offline.paidAt, note: '', seller, issuer: settings, refundOf: null, refundedBy: null, offline: offline.ref,
      lines: lines.map((l, i) => ({ id: i, ...l.sold, qty: l.qty, ...priced.lines[i], returned: 0, cost: null })),
    }
  }

  return (
    <Dialog title={`Encaisser ${fmt(total)}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!missing) void submit(false)
        }}
      >
        <fieldset className="choices">
          <legend>Moyen de paiement</legend>
          {methods.map((m) => (
            <label key={m}>
              <input type="radio" name="payment" checked={method === m} onChange={() => setMethod(m)} />
              <PaymentLabel method={m} />
            </label>
          ))}
          <label>
            <input type="radio" name="payment" checked={method === 'partage'} onChange={() => setMethod('partage')} />
            <ArrowsSplitIcon aria-hidden />
            Partagé
          </label>
        </fieldset>
        {method === 'especes' && (
          <>
            <label>
              Montant reçu
              <input data-focus inputMode="decimal" value={cash} onFocus={(e) => e.target.select()} onChange={(e) => setCash(e.target.value)} />
            </label>
            <div className="notes">
              <button type="button" onClick={() => setCash(input(total, factor))}>
                Compte juste
              </button>
              {notes.slice(0, 4).map((n) => (
                <button key={n} type="button" onClick={() => setCash(input(n, factor))}>
                  {fmt(n)}
                </button>
              ))}
            </div>
          </>
        )}
        {method === 'partage' && (
          <fieldset className="shares">
            <legend>Montant de chaque paiement</legend>
            {methods.map((m) => (
              <div key={m}>
                <label htmlFor={`part-${m}`}>
                  <PaymentLabel method={m} />
                </label>
                {!shares[m] && given > 0 && given < total && (
                  <button type="button" className="quiet" aria-label={`Le reste en ${PAYMENT_NAMES[m]}`} onClick={() => setShares({ ...shares, [m]: input(total - given, factor) })}>
                    Le reste
                  </button>
                )}
                <input id={`part-${m}`} inputMode="decimal" value={shares[m] ?? ''} onChange={(e) => setShares({ ...shares, [m]: e.target.value })} />
              </div>
            ))}
          </fieldset>
        )}
        {(method === 'especes' || method === 'partage') && (
          <p className="display">
            {given < total ? 'Il manque' : 'À rendre'} <b>{fmt(Math.abs(given - total))}</b>
          </p>
        )}
        {given > total && settled.error && <p className="error">{settled.error}</p>}
        <div className="row">
          {settled.payments.some((p) => p.method === 'especes') && drawerField}
          <label>
            {onCredit ? 'Nom du client' : 'Nom du client (facultatif)'}
            <input value={customer} required={onCredit} maxLength={200} list="clients" onChange={(e) => setCustomer(e.target.value)} />
            <datalist id="clients">
              {customers.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
            {onCredit && <small>{debt > 0 ? `Doit déjà ${fmt(debt)}.` : 'Écrivez toujours le nom complet, de la même façon.'}</small>}
          </label>
        </div>
        {error && (
          <div className="error" role="alert">
            <p>{error}</p>
            {shortages.length > 0 && (
              <ul>
                {shortages.map((s) => (
                  <li key={s.name}>
                    {s.name} : il en faut {qtyUnit(s.needed, s.unit)}, il en reste {qtyUnit(s.stock, s.unit)}.
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {shortages.length > 0 ? (
          <BusyButton type="button" className="primary" busy={busy} disabled={missing} onClick={() => submit(true)}>
            Vendre quand même
          </BusyButton>
        ) : (
          <BusyButton className="primary" busy={busy} disabled={missing}>
            {onCredit && settled.payments.length === 1 ? 'Vendre à crédit' : 'Valider le paiement'}
          </BusyButton>
        )}
      </form>
    </Dialog>
  )
}
