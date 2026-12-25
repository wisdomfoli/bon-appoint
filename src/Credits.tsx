import { HandCoinsIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Customer, Drawer, Repayment, Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { useDrawer } from './Drawers.tsx'
import { dayTime, input, money, moneyFactor, parse, PAYMENT_NAMES, paymentsIn } from './format.ts'
import { PaymentLabel } from './Payments.tsx'

type Props = {
  settings: Settings
  customers: Customer[]
  drawers: Drawer[]
  /** Remboursements de la période affichée. */
  repayments: Repayment[]
  onSaved: () => Promise<void>
}

export function Credits({ settings, customers, drawers, repayments, onSaved }: Props) {
  const [paying, setPaying] = useState<Customer | null>(null)
  const debtors = customers.filter((c) => c.owed > 0)
  const fmt = (amount: number) => money(amount, settings.currency)
  if (!debtors.length && !repayments.length) return null
  return (
    <section className="closings">
      <h2>Crédits clients</h2>
      {debtors.length > 0 ? (
        <>
          <p>
            On vous doit <b>{fmt(debtors.reduce((sum, c) => sum + c.owed, 0))}</b> en tout, toutes dates confondues.
          </p>
          <ul className="sellers">
            {debtors.map((c) => (
              <li key={c.id}>
                <span>
                  <b>{c.name}</b> <small>doit {fmt(c.owed)}</small>
                </span>
                <button className="quiet" aria-label={`Encaisser un remboursement de ${c.name}`} onClick={() => setPaying(c)}>
                  <HandCoinsIcon aria-hidden /> Encaisser
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Personne ne vous doit d'argent.</p>
      )}
      {repayments.length > 0 && (
        <div className="scroll">
          <table className="list">
            <thead>
              <tr>
                <th>Remboursé le</th>
                <th>Client</th>
                <th className="extra">Paiement</th>
                <th className="num">Montant</th>
              </tr>
            </thead>
            <tbody>
              {repayments.map((r) => (
                <tr key={r.id}>
                  <td>{dayTime(r.paidAt, settings.timeZone)}</td>
                  <td>
                    {r.customer} {r.seller && <small className="by">par {r.seller}</small>}
                  </td>
                  <td className="extra">{PAYMENT_NAMES[r.method]}</td>
                  <td className="num">{fmt(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {paying && <RepayDialog {...{ settings, drawers, onSaved }} customer={paying} onClose={() => setPaying(null)} />}
    </section>
  )
}

type RepayProps = Pick<Props, 'settings' | 'drawers' | 'onSaved'> & { customer: Customer; onClose: () => void }

function RepayDialog({ settings, drawers, customer, onSaved, onClose }: RepayProps) {
  const factor = moneyFactor(settings.currency)
  const fmt = (amount: number) => money(amount, settings.currency)
  // Le même identifiant sert à chaque nouvel essai : le serveur ne compte le remboursement qu'une fois.
  const [requestId] = useState(() => crypto.randomUUID())
  const methods = paymentsIn(settings.timeZone).filter((m) => m !== 'credit')
  const [method, setMethod] = useState(methods[0])
  const [value, setValue] = useState(input(customer.owed, factor))
  const { drawerId, field } = useDrawer(drawers)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const amount = parse(value, factor)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await api('POST', `/customers/${customer.id}/payments`, { requestId, method, amount, drawerId })
      await onSaved()
      onClose()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <Dialog title={`Remboursement de ${customer.name}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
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
        </fieldset>
        <label>
          Montant remboursé
          <input data-focus required inputMode="decimal" value={value} onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} />
        </label>
        <p className="display">
          Devra encore <b>{fmt(Math.max(0, customer.owed - (amount ?? 0)))}</b>
        </p>
        {method === 'especes' && field}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <BusyButton className="primary" busy={busy} disabled={!amount || amount > customer.owed}>
          Enregistrer le remboursement
        </BusyButton>
      </form>
    </Dialog>
  )
}
