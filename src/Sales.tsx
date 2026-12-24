import { CalendarBlankIcon, WalletIcon } from '@phosphor-icons/react'
import flatpickr from 'flatpickr'
import 'flatpickr/dist/flatpickr.min.css'
import { French } from 'flatpickr/dist/l10n/fr.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PAYMENTS, type Sale, type Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { Dialog } from './Dialog.tsx'
import { money, PAYMENT_NAMES, time } from './format.ts'
import { PAYMENT_ICONS } from './icons.ts'
import { Invoice } from './Invoice.tsx'

const isoDay = (date: Date) => date.toLocaleDateString('sv')

export function Sales({ settings, refresh }: { settings: Settings; refresh: (done?: string) => Promise<void> }) {
  const [day, setDay] = useState(() => isoDay(new Date()))
  const [sales, setSales] = useState<Sale[] | null>(null)
  const [selected, setSelected] = useState<Sale | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [busy, setBusy] = useState(false)
  const [requestId, setRequestId] = useState('')
  const [error, setError] = useState('')
  const fmt = (amount: number) => money(amount, settings.currency)

  const load = useCallback(async () => {
    try {
      setSales(await api<Sale[]>('GET', `/sales?day=${day}`))
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [day])
  useEffect(() => void load(), [load])

  const dayRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const picker = flatpickr(dayRef.current!, {
      locale: French,
      dateFormat: 'l j F Y',
      defaultDate: 'today',
      maxDate: 'today',
      monthSelectorType: 'static',
      disableMobile: true,
      // La caisse peut rester ouverte après minuit.
      onOpen: (_dates, _text, self) => self.set('maxDate', 'today'),
      onChange: ([date]) => date && setDay(isoDay(date)),
    })
    return () => picker.destroy()
  }, [])

  const close = () => {
    setSelected(null)
    setCancelling(false)
    setError('')
  }

  async function cancel(form: FormData) {
    setBusy(true)
    try {
      const credit = await api<Sale>('POST', `/sales/${selected!.id}/refund`, {
        requestId,
        note: String(form.get('note')),
        restock: form.has('restock'),
      })
      setCancelling(false)
      setSelected(credit)
      await Promise.all([load(), refresh()])
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  const total = (list: Sale[]) => list.reduce((sum, s) => sum + s.total, 0)
  return (
    <main className="page">
      <div className="head">
        <h1>Ventes</h1>
        <label className="date">
          <CalendarBlankIcon aria-hidden />
          <input ref={dayRef} aria-label="Jour affiché" />
        </label>
      </div>
      {error && !selected && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {sales?.length === 0 && <p className="empty">Aucune vente ce jour-là.</p>}
      {sales && sales.length > 0 && (
        <>
          <dl className="day">
            <div>
              <WalletIcon aria-hidden />
              <dt>Total du jour</dt>
              <dd>{fmt(total(sales))}</dd>
            </div>
            {PAYMENTS.map((p) => {
              const PaymentIcon = PAYMENT_ICONS[p]
              return (
                <div key={p}>
                  <PaymentIcon aria-hidden />
                  <dt>{PAYMENT_NAMES[p]}</dt>
                  <dd>{fmt(total(sales.filter((s) => s.payment === p)))}</dd>
                </div>
              )
            })}
          </dl>
          <div className="scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th className="extra">Heure</th>
                  <th>Client ou commande</th>
                  <th className="extra">Paiement</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id} className={s.refundedBy ? 'cancelled' : undefined}>
                    <td className="number">
                      <button className="link" onClick={() => setSelected(s)}>
                        {s.number}
                      </button>
                      {s.refundedBy && <small> annulée</small>}
                    </td>
                    <td className="extra">{time(s.paidAt)}</td>
                    <td>{s.customer || s.label}</td>
                    <td className="extra">{PAYMENT_NAMES[s.payment]}</td>
                    <td className="num">{fmt(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {selected && (
        <Dialog title={`${selected.kind === 'avoir' ? 'Avoir' : 'Facture'} ${selected.number}`} onClose={close}>
          <Invoice key={selected.id} sale={selected}>
            {selected.kind === 'facture' && !selected.refundedBy && !cancelling && (
              <button
                className="quiet danger"
                onClick={() => {
                  setRequestId(crypto.randomUUID())
                  setCancelling(true)
                }}
              >
                Annuler cette facture
              </button>
            )}
          </Invoice>
          {cancelling && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                void cancel(new FormData(e.currentTarget))
              }}
            >
              <p>La facture reste dans l'historique. Un avoir du même montant est créé.</p>
              <label>
                Raison
                <input name="note" required autoFocus maxLength={200} />
              </label>
              <label className="check">
                <input type="checkbox" name="restock" defaultChecked={settings.type !== 'restaurant'} />
                Remettre les articles en stock
              </label>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <BusyButton className="primary" busy={busy}>
                Créer l'avoir
              </BusyButton>
            </form>
          )}
        </Dialog>
      )}
    </main>
  )
}
