import { CheckCircleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { PAYMENTS, type Payment, type Sale, type Settings, type Shortage } from '../shared/types.ts'
import { api, ApiError, message } from './api.ts'
import type { Cart } from './App.tsx'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { input, money, moneyFactor, parse, PAYMENT_NAMES, qtyUnit } from './format.ts'
import { PAYMENT_ICONS } from './icons.ts'
import { Invoice } from './Invoice.tsx'

type Props = { settings: Settings; cart: Cart; total: number; onPaid: () => Promise<void>; onClose: () => void }

export function PayDialog({ settings, cart, total, onPaid, onClose }: Props) {
  // Le même identifiant sert à chaque nouvel essai : le serveur ne facture qu'une fois.
  const [requestId] = useState(() => crypto.randomUUID())
  const [payment, setPayment] = useState<Payment>('especes')
  const [customer, setCustomer] = useState(settings.type === 'restaurant' ? '' : cart.label)
  const factor = moneyFactor(settings.currency)
  const [cash, setCash] = useState(input(total, factor))
  const [shortages, setShortages] = useState<Shortage[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sale, setSale] = useState<Sale | null>(null)

  if (sale)
    return (
      <Dialog title={`Facture ${sale.number}`} onClose={onClose}>
        <p className="paid">
          <CheckCircleIcon weight="fill" aria-hidden /> Paiement enregistré
        </p>
        {sale.payment === 'especes' && sale.received > sale.total && (
          <p className="display">
            À rendre <b>{money(sale.received - sale.total, settings.currency)}</b>
          </p>
        )}
        <Invoice sale={sale}>
          <button className="primary" autoFocus onClick={onClose}>
            Vente suivante
          </button>
        </Invoice>
      </Dialog>
    )

  const received = parse(cash, factor)
  const missing = payment === 'especes' && (received === null || received < total)
  const notes = [500, 1000, 2000, 5000, 10000].filter((n) => n > total)

  async function submit(allowShortage: boolean) {
    setBusy(true)
    setError('')
    try {
      const paid = await api<Sale>('POST', '/sales', {
        requestId,
        orderId: cart.orderId,
        label: cart.label,
        customer,
        payment,
        received: payment === 'especes' ? received : 0,
        lines: cart.lines,
        discount: cart.discount,
        allowShortage,
      })
      setSale(paid)
      await onPaid()
    } catch (err) {
      setShortages((err instanceof ApiError && err.shortages) || [])
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={`Encaisser ${money(total, settings.currency)}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!missing) void submit(false)
        }}
      >
        <fieldset className="choices">
          <legend>Moyen de paiement</legend>
          {PAYMENTS.map((p) => {
            const PaymentIcon = PAYMENT_ICONS[p]
            return (
              <label key={p}>
                <input type="radio" name="payment" checked={payment === p} onChange={() => setPayment(p)} />
                <PaymentIcon aria-hidden />
                {PAYMENT_NAMES[p]}
              </label>
            )
          })}
        </fieldset>
        {payment === 'especes' && (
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
                  {money(n, settings.currency)}
                </button>
              ))}
            </div>
            <p className="display">
              {missing ? 'Il manque' : 'À rendre'} <b>{money(Math.abs((received ?? 0) - total), settings.currency)}</b>
            </p>
          </>
        )}
        <label>
          Nom du client sur la facture (facultatif)
          <input value={customer} maxLength={200} onChange={(e) => setCustomer(e.target.value)} />
        </label>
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
            Valider le paiement
          </BusyButton>
        )}
      </form>
    </Dialog>
  )
}
