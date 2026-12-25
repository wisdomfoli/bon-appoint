import { CalendarBlankIcon, CoinsIcon, FileXlsIcon, WalletIcon } from '@phosphor-icons/react'
import flatpickr from 'flatpickr'
import 'flatpickr/dist/flatpickr.min.css'
import { French } from 'flatpickr/dist/l10n/fr.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dayIn } from '../shared/dates.ts'
import { PAYMENTS, type Closing, type Sale, type Settings } from '../shared/types.ts'
import { api, message } from './api.ts'
import { BusyButton } from './BusyButton.tsx'
import { ClosingDialog } from './ClosingDialog.tsx'
import { Dialog } from './Dialog.tsx'
import { bestSellers, download, salesCsv } from './export.ts'
import { dateTime, dayTime, gap, isoDay, money, PAYMENT_NAMES, periodOf, PERIODS, qtyUnit, time } from './format.ts'
import { PAYMENT_ICONS } from './icons.ts'
import { Invoice } from './Invoice.tsx'

const today = (timeZone: string) => dayIn(timeZone)(new Date().toISOString())
const noon = (day: string) => new Date(`${day}T12:00`)
const longDay = (day: string) => noon(day).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' })

type Props = { settings: Settings; refresh: (done?: string) => Promise<void>; isManager: boolean }

export function Sales({ settings, refresh, isManager }: Props) {
  const [day, setDay] = useState(() => today(settings.timeZone))
  const [period, setPeriod] = useState<keyof typeof PERIODS>('jour')
  const { from, to } = periodOf(period, day)
  const [closings, setClosings] = useState<Closing[]>([])
  const [closing, setClosing] = useState(false)
  const [sales, setSales] = useState<Sale[] | null>(null)
  const [selected, setSelected] = useState<Sale | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [busy, setBusy] = useState(false)
  const [requestId, setRequestId] = useState('')
  const [error, setError] = useState('')
  const fmt = (amount: number) => money(amount, settings.currency)

  const load = useCallback(async () => {
    try {
      const [list, closed] = await Promise.all([
        api<Sale[]>('GET', `/sales?from=${from}&to=${to}`),
        api<Closing[]>('GET', `/closings?from=${from}&to=${to}`),
      ])
      setSales(list)
      setClosings(closed)
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }, [from, to])
  useEffect(() => void load(), [load])

  const { timeZone } = settings
  const dayRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const picker = flatpickr(dayRef.current!, {
      locale: French,
      dateFormat: 'l j F Y',
      defaultDate: noon(today(timeZone)),
      maxDate: noon(today(timeZone)),
      monthSelectorType: 'static',
      disableMobile: true,
      // La caisse peut rester ouverte après minuit.
      onOpen: (_dates, _text, self) => self.set('maxDate', noon(today(timeZone))),
      onChange: ([date]) => date && setDay(isoDay(date)),
    })
    return () => picker.destroy()
  }, [timeZone])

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
      await Promise.all([load(), refresh('Facture annulée, avoir créé.')])
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  const best = bestSellers(sales ?? [])
  const total = (list: Sale[]) => list.reduce((sum, s) => sum + s.total, 0)
  return (
    <main className="page">
      <div className="head">
        <h1>Ventes</h1>
        <div className="actions">
          <button disabled={!sales?.length} onClick={() => download(`ventes-${from}${from === to ? '' : `-au-${to}`}.csv`, new Blob([salesCsv(sales!)], { type: 'text/csv;charset=utf-8' }))}>
            <FileXlsIcon aria-hidden /> Exporter pour Excel
          </button>
          <button onClick={() => setClosing(true)}>
            <CoinsIcon aria-hidden /> Clôturer la caisse
          </button>
        </div>
      </div>
      <div className="head period">
        <div className="categories" role="group" aria-label="Période">
          {Object.entries(PERIODS).map(([key, name]) => (
            <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key as typeof period)}>
              {name}
            </button>
          ))}
        </div>
        <label className="date">
          <CalendarBlankIcon aria-hidden />
          <input ref={dayRef} aria-label="Jour affiché" />
        </label>
      </div>
      {period !== 'jour' && (
        <p className="range">
          Du {longDay(from)} au {longDay(to)}
        </p>
      )}
      {error && !selected && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {sales?.length === 0 && <p className="empty">Aucune vente sur cette période.</p>}
      {sales && sales.length > 0 && (
        <>
          <dl className="day">
            <div>
              <WalletIcon aria-hidden />
              <dt>Total {period === 'jour' ? 'du jour' : period === 'mois' ? 'du mois' : 'de la semaine'}</dt>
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
          {best.length > 0 && (
            <section className="best">
              <h2>Les plus vendus</h2>
              <ol>
                {best.map((i) => (
                  <li key={i.name}>
                    <span>{i.name}</span>
                    <small>{qtyUnit(i.qty, i.unit)}{i.unit === 'pièce' && (i.qty < 2000 ? ' vendu' : ' vendus')}</small>
                    <b>{fmt(i.total)}</b>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <div className="scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th className="extra">{period === 'jour' ? 'Heure' : 'Date'}</th>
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
                    <td className="extra">{period === 'jour' ? time(s.paidAt, timeZone) : dayTime(s.paidAt, timeZone)}</td>
                    <td>
                      {s.customer || s.label} {s.seller && <small className="by">par {s.seller}</small>}
                    </td>
                    <td className="extra">{PAYMENT_NAMES[s.payment]}</td>
                    <td className="num">{fmt(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {closings.length > 0 && (
        <section className="closings">
          <h2>Clôtures</h2>
          <div className="scroll">
            <table className="list">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num extra">Attendu</th>
                  <th className="num">Compté</th>
                  <th className="num">Écart</th>
                </tr>
              </thead>
              <tbody>
                {closings.map((c) => {
                  const diff = c.counted - c.opening - c.cash
                  return (
                    <tr key={c.id}>
                      <td>
                        {dateTime(c.closedAt, timeZone)} {c.seller && <small>par {c.seller}</small>}{' '}
                        {c.counted > c.kept && <small>{fmt(c.counted - c.kept)} retirés</small>} {c.note && <small>« {c.note} »</small>}
                      </td>
                      <td className="num extra">{fmt(c.opening + c.cash)}</td>
                      <td className="num">{fmt(c.counted)}</td>
                      <td className="num">
                        {diff ? <span className={diff < 0 ? 'low' : undefined}>{gap(diff)} {fmt(Math.abs(diff))}</span> : gap(0)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {closing && (
        <ClosingDialog
          settings={settings}
          isManager={isManager}
          onSaved={async () => {
            await Promise.all([load(), refresh('Clôture enregistrée.')])
          }}
          onClose={() => setClosing(false)}
        />
      )}
      {selected && (
        <Dialog title={`${selected.kind === 'avoir' ? 'Avoir' : 'Facture'} ${selected.number}`} onClose={close}>
          <Invoice key={selected.id} sale={selected}>
            {isManager && selected.kind === 'facture' && !selected.refundedBy && !cancelling && (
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
